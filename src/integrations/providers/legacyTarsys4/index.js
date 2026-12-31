const { TYPE, FILTERS } = require('./search');
const { normalizeLegacyConfig } = require('./config');

function createLegacyTarsys4Provider({ credentialStore, sessions } = {}) {
  return {
    type: TYPE,
    label: 'Tedial Legacy Tarsys4',
    capabilities: ['search', 'metadata', 'thumbnail', 'video-preview-114', 'audio-preview-186'],
    mediaTypes: ['video', 'audio', 'photo'],
    searchFilters: Object.keys(FILTERS),
    previewMode: false,
    status: 'configuration_required',
    normalizeConfig: normalizeLegacyConfig,
    async testConnection(integration, user) {
      if (credentialStore && sessions) {
        if (!user?.username) throw new Error('Authenticated MetMAM user is required.');
        const credentials = await credentialStore.get(integration.id, user.username);
        await sessions.getSession(integration, user.username, credentials, { force: true });
        return { connected: true, status: 'authenticated', messageKey: 'legacy_authenticated',
          message: 'Tedial login succeeded. Search scope and media access still require verification.' };
      }
      return {
        connected: false,
        status: 'configuration_required',
        message: 'Legacy Tarsys4: account model, archive access scope and live SOAP/session verification are pending.',
        messageKey: 'legacy_configuration_required'
      };
    }
  };
}
module.exports = { createLegacyTarsys4Provider };
