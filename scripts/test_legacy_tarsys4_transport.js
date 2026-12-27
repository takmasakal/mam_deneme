const assert = require('node:assert/strict');
const http = require('node:http');
const { postSoap } = require('../src/integrations/providers/legacyTarsys4/soapTransport');

async function run() {
  const sockets = new Set();
  let calls = 0;
  const body = '<search>atatürk İSTANBUL &amp; TÜRKİYE</search>';
  const server = http.createServer(async (req, res) => {
    calls++; sockets.add(req.socket);
    assert.equal(req.method, 'POST');
    assert.equal(req.headers.connection, 'close');
    assert.equal(req.headers['accept-encoding'], 'identity');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const received = Buffer.concat(chunks);
    assert.equal(Number(req.headers['content-length']), received.length);
    assert.equal(received.toString('utf8'), body);
    if (req.url === '/redirect') {
      res.writeHead(307, { Location: '/unexpected' }); res.end(); return;
    }
    if (req.url === '/slow') {
      res.writeHead(200, { 'Content-Type': 'text/xml' }); res.flushHeaders();
      res.write('<partial>'); return;
    }
    res.setHeader('Content-Type', 'text/xml; charset=UTF-8');
    res.end('<result>Türkçe</result>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    for (let count = 0; count < 3; count++) {
      const response = await postSoap(base + '/soap', { body, headers: { SOAPAction: '"search"' }, signal: AbortSignal.timeout(1000) });
      assert.equal(await response.text(), '<result>Türkçe</result>');
    }
    assert.equal(sockets.size, 3);
    const redirect = await postSoap(base + '/redirect', { body });
    assert.equal(redirect.status, 307); await redirect.body.cancel(); assert.equal(calls, 4);
    const controller = new AbortController();
    const slow = await postSoap(base + '/slow', { body, signal: controller.signal });
    const reading = slow.text(); controller.abort();
    await assert.rejects(reading);
    await assert.rejects(postSoap('file:///no-access', { body }));
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
  console.log('Legacy SOAP transport: isolated connections, UTF-8 byte length, redirects and cancellation passed.');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
