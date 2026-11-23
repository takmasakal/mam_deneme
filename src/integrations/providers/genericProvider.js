function createGenericProvider() {
  return {
    type: 'generic',
    label: 'Genel entegrasyon',
    capabilities: [],
    async testConnection(integration = {}) {
      return {
        connected: false,
        status: 'configuration_required',
        message: `${integration.name || integration.type || 'Entegrasyon'} için bağlantı adaptörü henüz yapılandırılmadı.`
      };
    }
  };
}

module.exports = { createGenericProvider };
