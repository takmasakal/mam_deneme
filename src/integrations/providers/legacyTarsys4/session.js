
const { createHash } = require('node:crypto');
const { parseLoginResponse } = require('./metadata');
const { postSoap } = require('./soapTransport');

const escapeXml = (text) => String(text)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');

function buildLoginRequest(username, password) {
  return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:td="http://www.tedial.com/iTarsys4/">' +
    '<soap:Header/><soap:Body><td:login><td:username>' + escapeXml(username) +
    '</td:username><td:userpassword>' + escapeXml(password) +
    '</td:userpassword></td:login></soap:Body></soap:Envelope>';
}

function createLegacySessionManager({
  fetchImpl = postSoap
} = {}) {

  const sessions = new Map();
  const pending = new Map();

  async function login(url, credentials) {

    const response = await fetchImpl(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'text/xml; charset=UTF-8',
        SOAPAction: '"login"'
      },
      body: buildLoginRequest(
        credentials.username,
        credentials.password
      )
    });

    if (!response.ok) {
      throw new Error(
        'Tedial login failed (HTTP ' + response.status + ').'
      );
    }

    const chunks = [];
    let length = 0;

    for await (const chunk of response.body) {
      length += chunk.length;

      if (length > 1024 * 1024) {
        throw new Error(
          'Tedial login response exceeds the size limit.'
        );
      }

      chunks.push(chunk);
    }

    return parseLoginResponse(
      Buffer.concat(chunks).toString('utf8')
    );
  }

  async function getSession(
    integration,
    principal,
    credentials,
    { force = false } = {}
  ) {

    if (!integration.config.authUrl) {
      throw new Error('AuthService URL is required.');
    }

    const key = createHash('sha256')
      .update(JSON.stringify([
        integration.id,
        principal,
        integration.config.authUrl,
        credentials.username,
        credentials.password
      ]))
      .digest('hex');

    if (!force && sessions.has(key)) {
      return sessions.get(key);
    }

    if (pending.has(key)) {
      return pending.get(key);
    }

    const request = login(
      integration.config.authUrl,
      credentials
    ).then((session) => {

      if (sessions.size >= 100) {
        sessions.delete(sessions.keys().next().value);
      }

      sessions.set(key, session);

      return session;

    }).finally(() => pending.delete(key));

    pending.set(key, request);

    try {

      return await request;

    } catch (error) {

      sessions.delete(key);

      throw new Error(error.message?.startsWith('Tedial login')
        ? error.message : 'Tedial login could not be completed.');
    }
  }

  return { getSession };
}

module.exports = {
  createLegacySessionManager,
  buildLoginRequest
};
