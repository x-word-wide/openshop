// Anchor webhook receiver — verifies HMAC-SHA1 and dispatches to handlers. Ports
// BuyChat's verifyWebhook (Base64(HMAC_SHA1_hexdigest)) + the route dispatch pattern.
import http from 'node:http';
import { anchor } from '../anchor/anchor-client.mjs';

// Handlers: { onKycStatus(event), onFunding(event), onUnknown(event) } — each optional.
export function verifyAndDispatch(rawBody, headers, handlers = {}) {
  const sig = headers['x-anchor-signature'];
  const result = anchor.verifyWebhook(rawBody, sig);
  if (!result.verified) return { verified: false, reason: 'bad signature' };

  const { eventType, payload } = result;
  if (/customer\.identification\.(approved|rejected)/i.test(eventType ?? '')) {
    handlers.onKycStatus?.({ status: /approved/i.test(eventType) ? 'approved' : 'rejected', payload });
  } else if (/transfer|transaction|account\.credit/i.test(eventType ?? '')) {
    handlers.onFunding?.({ eventType, payload });
  } else {
    handlers.onUnknown?.({ eventType, payload });
  }
  return { verified: true, eventType, eventId: result.eventId };
}

// Minimal HTTP server (no framework) for the webhook endpoint.
export function startServer(port = 3006, handlers = {}) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/webhook/anchor') {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const r = verifyAndDispatch(raw, req.headers, handlers);
      res.writeHead(r.verified ? 200 : 401, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r));
    });
  });
  server.listen(port);
  return server;
}
