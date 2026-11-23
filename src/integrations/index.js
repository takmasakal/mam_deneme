const { createIntegrationService } = require('./integrationService');
const { registerIntegrationRoutes } = require('./routes');
const { createSasProvider } = require('./providers/sasProvider');
const { createGenericProvider } = require('./providers/genericProvider');

function createIntegrationModule({ pool, idFactory, resolveEffectivePermissions, recordAuditEvent } = {}) {
  const previewMode = String(process.env.MAM_INTEGRATION_PREVIEW_MODE || '').trim().toLowerCase() === 'true';
  const providers = [createSasProvider({ previewMode })];
  const service = createIntegrationService({ pool, idFactory, providers, fallbackProvider: createGenericProvider() });
  return {
    ensureSchema: service.ensureSchema,
    registerRoutes(app) {
      registerIntegrationRoutes(app, { service, resolveEffectivePermissions, recordAuditEvent });
    },
    service,
    providers: providers.map(({ type, label, capabilities }) => ({ type, label, capabilities }))
  };
}

module.exports = { createIntegrationModule };
