import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SchemaLLMClient, parseJsonReply } from '../src/llm/client.ts';

test('parseJsonReply handles plain, fenced and wrapped JSON', () => {
  assert.deepEqual(parseJsonReply('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonReply('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(parseJsonReply('Here you go: {"a":3} done'), { a: 3 });
  assert.throws(() => parseJsonReply('no json here'));
});

test('the openai-compatible provider posts to the configured endpoint and needs no key', async () => {
  let seen: { url: string; body: any; headers: any } | undefined;
  const fake = (async (url: string, init: any) => {
    seen = { url, body: JSON.parse(init.body), headers: init.headers };
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const c = new SchemaLLMClient({ provider: 'openai-compatible', endpoint: 'http://127.0.0.1:8080/v1/chat/completions', model: 'local-model' }, fake);
  assert.deepEqual(await c.completeJson({ system: 'sys', user: 'hi' }), { ok: true });
  assert.equal(seen!.url, 'http://127.0.0.1:8080/v1/chat/completions');
  assert.equal(seen!.body.model, 'local-model');
  assert.equal(seen!.body.messages[0].role, 'system');
});

test('the claude schema builds a request with a separate system field', async () => {
  let body: any;
  const fake = (async (_u: string, init: any) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"ok":1}' }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const c = new SchemaLLMClient({ provider: 'claude', apiKey: 'k' }, fake);
  assert.deepEqual(await c.completeJson({ system: 'sys', user: 'hi' }), { ok: 1 });
  assert.equal(body.system, 'sys');
});

test('unknown providers fail at construction', () => {
  assert.throws(() => new SchemaLLMClient({ provider: 'nope' }));
  assert.throws(() => new SchemaLLMClient({ provider: 'openai-compatible' }));
});

test('reasoning blocks before the JSON are ignored', () => {
  assert.deepEqual(parseJsonReply('<think>let me think {not json}</think>\n{"a":4}'), { a: 4 });
});
