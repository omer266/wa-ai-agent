import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSignals, sanitizeReply, violatesSafety, classifyInbound } from '../src/policy.js';
import { parseModelJson } from '../src/ai.js';
import { verifySignature } from '../src/webhook.js';
import crypto from 'node:crypto';

test('signals catch money, personal data and urgency', () => {
  assert.equal(detectSignals('bhai 2000 rupees bhej de').money, true);
  assert.equal(detectSignals('apna otp batao').personal_data, true);
  assert.equal(detectSignals('jaldi aa jao urgent hai').urgent, true);
  assert.equal(detectSignals('kal milte hain').money, false);
});

test('classifyInbound escalates important contacts and sensitive text', () => {
  assert.equal(classifyInbound({ text: 'hello', waId: '1', importantContacts: ['1'] }).action, 'escalate');
  assert.equal(classifyInbound({ text: 'hello', waId: '1' }).action, 'reply');
  assert.equal(classifyInbound({ text: 'hello', waId: '1', rule: { neverReply: true } }).action, 'ignore');
});

test('sanitizeReply strips markdown and enforces limits', () => {
  const out = sanitizeReply('*han* yaar\n\n```js\ncode\n```\nline3\nline4', { maxChars: 100, maxLines: 2 });
  assert.equal(out.split('\n').length, 2);
  assert.ok(!out.includes('*'));
  assert.ok(out.length <= 101);
});

test('violatesSafety blocks promises and personal data', () => {
  assert.equal(violatesSafety('main promise karta hun'), true);
  assert.equal(violatesSafety('mera address bhej deta hun'), true);
  assert.equal(violatesSafety('han yaar kal baat karte hain'), false);
});

test('parseModelJson accepts fenced and chatty JSON', () => {
  assert.deepEqual(parseModelJson('```json\n{"reply":"hi"}\n```'), { reply: 'hi' });
  assert.deepEqual(parseModelJson('sure: {"reply":"hi","needs_owner":false} done'), { reply: 'hi', needs_owner: false });
  assert.equal(parseModelJson('no json here'), null);
});

test('verifySignature accepts only the right HMAC', () => {
  const body = Buffer.from('{"a":1}');
  const good = `sha256=${crypto.createHmac('sha256', 'secret').update(body).digest('hex')}`;
  assert.equal(verifySignature({ appSecret: 'secret', rawBody: body, header: good }), true);
  assert.equal(verifySignature({ appSecret: 'other', rawBody: body, header: good }), false);
  assert.equal(verifySignature({ appSecret: 'secret', rawBody: body, header: 'sha256=deadbeef' }), false);
  assert.equal(verifySignature({ appSecret: 'secret', rawBody: body, header: '' }), false);
});
