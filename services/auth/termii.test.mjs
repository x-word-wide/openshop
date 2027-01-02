// Test-only: Termii SMS delivery — recipient normalization, payload, channel cascade,
// failure surfacing, and unconfigured behavior.
import assert from 'node:assert';
import {
  termiiRecipient,
  otpMessage,
  sendTermiiSms,
  createTermiiDelivery,
} from './termii.mjs';

// 1. Recipients are bare international digits.
assert.strictEqual(termiiRecipient('+2348031234567'), '2348031234567');
assert.strictEqual(termiiRecipient('+234 803 123 4567'), '2348031234567');
assert.strictEqual(termiiRecipient('08031234567'), '08031234567');
assert.strictEqual(termiiRecipient(''), '');

// 2. OTP message includes the code and the WebOTP origin-bound line.
const msg = otpMessage('123456');
assert.ok(msg.includes('123456'));
assert.ok(msg.includes('@buychat.ng #123456'));

// 3. Send payload uses Termii V3 /api/sms/send with bare recipient and expected fields.
{
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ message_id: 'mid-1', code: 'ok' }), { status: 200 });
  };
  const result = await sendTermiiSms({
    phone: '+234 803 123 4567',
    message: msg,
    apiKey: 'key-123',
    senderId: 'BuyChat',
    baseUrl: 'https://example.test/',
    channel: 'generic',
    fetchImpl,
  });
  assert.deepStrictEqual(result, { messageId: 'mid-1', channel: 'generic' });
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(requests[0].url, 'https://example.test/api/sms/send');
  assert.strictEqual(requests[0].init.method, 'POST');
  assert.ok(requests[0].init.signal, 'request has a timeout signal');
  assert.deepStrictEqual(requests[0].body, {
    api_key: 'key-123',
    to: '2348031234567',
    from: 'BuyChat',
    sms: msg,
    type: 'plain',
    channel: 'generic',
  });
}

// 4. DND route sends from N-Alert.
{
  let body;
  const fetchImpl = async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ message_id: 'mid-2' }), { status: 200 });
  };
  const result = await sendTermiiSms({
    phone: '+2348031234567',
    message: msg,
    apiKey: 'k',
    channel: 'dnd',
    fetchImpl,
  });
  assert.strictEqual(result.channel, 'dnd');
  assert.strictEqual(body.from, 'N-Alert');
  assert.strictEqual(body.channel, 'dnd');
}

// 5. Provider rejection surfaces a useful error (not a silent success).
{
  const fetchImpl = async () =>
    new Response(JSON.stringify({ message: 'Insufficient balance' }), { status: 400 });
  await assert.rejects(
    () => sendTermiiSms({ phone: '+2348031234567', message: msg, apiKey: 'k', fetchImpl }),
    /Insufficient balance/,
  );
}

// 6. HTTP-200 with an error code (no message_id/ok) is still a failure.
{
  const fetchImpl = async () =>
    new Response(JSON.stringify({ code: 'error', message: 'bad sender' }), { status: 200 });
  await assert.rejects(
    () => sendTermiiSms({ phone: '+2348031234567', message: msg, apiKey: 'k', fetchImpl }),
    /bad sender/,
  );
}

// 7. Timeout aborts the request instead of hanging sign-in.
{
  const fetchImpl = (_url, init) =>
    new Promise((_, reject) => {
      // Keep the event loop alive for the unref'd AbortSignal timer in this test.
      const keepAlive = setTimeout(() => {}, 1000);
      init.signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(init.signal.reason ?? new Error('aborted'));
      });
    });
  await assert.rejects(
    () =>
      sendTermiiSms({
        phone: '+2348031234567',
        message: msg,
        apiKey: 'k',
        fetchImpl,
        timeoutMs: 10,
      }),
    /abort|timeout/i,
  );
}

// 8. Missing API key fails loudly for phone delivery.
await assert.rejects(
  () => sendTermiiSms({ phone: '+2348031234567', message: msg, apiKey: '' }),
  /not configured/,
);

// 9. Managed-first cascade: managed dnd fails, then managed generic wins.
{
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(`${url.includes('/otp/send') ? 'managed' : 'plain'}:${body.channel}`);
    if (body.channel === 'dnd') {
      return new Response(JSON.stringify({ message: 'dnd rejected' }), { status: 400 });
    }
    return new Response(JSON.stringify({ pinId: 'pin-9' }), { status: 200 });
  };
  const deliver = createTermiiDelivery({
    apiKey: 'k',
    channels: ['dnd', 'generic'],
    fetchImpl,
  });
  const result = await deliver({ channel: 'phone', destination: '+2348031234567', code: '111222' });
  assert.deepStrictEqual(calls, ['managed:dnd', 'plain:dnd', 'managed:generic']);
  assert.deepStrictEqual(result, { method: 'managed', pinId: 'pin-9', channel: 'generic' });
}

{
  const fetchImpl = async () =>
    new Response(JSON.stringify({ message: 'nope' }), { status: 400 });
  const deliver = createTermiiDelivery({ apiKey: 'k', channels: ['dnd', 'generic'], fetchImpl });
  await assert.rejects(
    () => deliver({ channel: 'phone', destination: '+2348031234567', code: '111222' }),
    /could not send SMS.*dnd managed.*generic plain/,
  );
}

// 10. No API key -> phone and email delivery throw; email calls Termii when configured.
{
  const deliver = createTermiiDelivery({
    apiKey: '',
    fetchImpl: async () => {
      throw new Error('fetch should not be called without a key');
    },
  });
  await assert.rejects(
    () => deliver({ channel: 'phone', destination: '+2348031234567', code: '111222' }),
    /not configured/,
  );
  await assert.rejects(
    () => deliver({ channel: 'email', destination: 'ada@example.com', code: '111222' }),
    /not configured/,
  );
}
{
  let seen = null;
  const deliver = createTermiiDelivery({
    apiKey: 'k',
    fetchImpl: async (url, opts) => {
      seen = { url, body: JSON.parse(opts.body) };
      return new Response(JSON.stringify({ error: false }), { status: 200 });
    },
  });
  const result = await deliver({ channel: 'email', destination: 'ada@example.com', code: '111222' });
  assert.deepStrictEqual(result, { method: 'email' });
  assert.strictEqual(seen.url, 'https://v3.api.termii.com/api/email/send');
  assert.strictEqual(seen.body.email_address, 'ada@example.com');
  assert.strictEqual(seen.body.api_key, 'k');
  assert.ok(seen.body.message.includes('111222'));
}

console.log('termii: OK (recipient + payload + channels + cascade + timeout + unconfigured)');
