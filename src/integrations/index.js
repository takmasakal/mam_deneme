const { createIntegrationService } = require('./integrationService');
const { registerIntegrationRoutes } = require('./routes');
const { createSasProvider } = require('./providers/sasProvider');
const { createGenericProvider } = require('./providers/genericProvider');
const { createLegacyTarsys4Provider } = require('./providers/legacyTarsys4');
const { createIntegrationCredentialStore } = require('./credentialStore');
const { createLegacySessionManager } = require('./providers/legacyTarsys4/session');
const { createLegacyRuntime } = require('./providers/legacyTarsys4/runtime');

function createIntegrationModule({ pool, idFactory, resolveEffectivePermissions, assetAccessService, recordAuditEvent } = {}) {
  const previewMode = String(process.env.MAM_INTEGRATION_PREVIEW_MODE || '').trim().toLowerCase() === 'true';
  const credentialStore = createIntegrationCredentialStore({ pool });
  const sessions = createLegacySessionManager();
  const legacyRuntime = createLegacyRuntime({ credentialStore, sessions });
  const providers = [createSasProvider({ previewMode }), createLegacyTarsys4Provider({ credentialStore, sessions })];
  const service = createIntegrationService({ pool, idFactory, providers, fallbackProvider: createGenericProvider() });
  return {
    async ensureSchema() {
      await service.ensureSchema();
      await credentialStore.ensureSchema();
    },
    registerRoutes(app) {
      registerIntegrationRoutes(app, { service, credentialStore, legacyRuntime, resolveEffectivePermissions, assetAccessService, recordAuditEvent });
    },
    service,
    providers: providers.map(({ type, label, capabilities }) => ({ type, label, capabilities }))
  };
}

module.exports = { createIntegrationModule };
