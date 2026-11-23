function createSasProvider({ previewMode = false } = {}) {
  return {
    type: 'sas',
    label: 'Tedial Evolution (SAS)',
    capabilities: ['summary', 'keywords'],
    async testConnection() {
      if (previewMode) {
        return {
          connected: true,
          status: 'preview',
          message: 'SAS demo connection is visible; no external API request was made.'
        };
      }
      return {
        connected: false,
        status: 'documentation_required',
        message: 'SAS API documentation and connection parameters are required.'
      };
    }
  };
}

module.exports = { createSasProvider };
