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

test('any model name is accepted, and the client id names provider and model', () => {
  const c = new SchemaLLMClient({ provider: 'claude', model: 'some-future-model', apiKey: 'k' });
  assert.equal(c.id, 'claude:some-future-model');
});

test('a 402 says to check the account credit', async () => {
  const fake = (async () => new Response('{"message":"x"}', { status: 402 })) as unknown as typeof fetch;
  const c = new SchemaLLMClient({ provider: 'mistral', apiKey: 'k' }, fake);
  await assert.rejects(c.completeJson({ system: 's', user: 'u' }), /payment required/);
});

test('a provider that rejects temperature gets a second try without it', async () => {
  const bodies: any[] = [];
  const fake = (async (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    bodies.push(b);
    if ('temperature' in b) return new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: '`temperature` is deprecated for this model.' } }), { status: 400 });
    return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"ok":1}' }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const c = new SchemaLLMClient({ provider: 'claude', apiKey: 'k', model: 'new-model' }, fake);
  assert.deepEqual(await c.completeJson({ system: 's', user: 'u' }), { ok: 1 });
  assert.equal(bodies.length, 2);
  assert.ok(!('temperature' in bodies[1]));
});

test('text is picked from the right block when a reply starts with a thinking block', async () => {
  const fake = (async () => new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: '{"ok":2}' }] }), { status: 200 })) as unknown as typeof fetch;
  const c = new SchemaLLMClient({ provider: 'claude', apiKey: 'k' }, fake);
  assert.deepEqual(await c.completeJson({ system: 's', user: 'u' }), { ok: 2 });
});

const capture = (replies: Response[]) => {
  const bodies: any[] = [];
  const fake = (async (_u: string, init: any) => (bodies.push(JSON.parse(init.body)), replies.shift()!)) as unknown as typeof fetch;
  return { bodies, fake };
};
const okReply = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
const local = { provider: 'openai-compatible', endpoint: 'http://127.0.0.1:8080/v1/chat/completions' };

test('local models answer without a thinking phase unless thinking is turned on', async () => {
  const off = capture([okReply()]);
  await new SchemaLLMClient(local, off.fake).completeJson({ system: 's', user: 'u' });
  assert.deepEqual(off.bodies[0].chat_template_kwargs, { enable_thinking: false });
  const on = capture([okReply()]);
  await new SchemaLLMClient({ ...local, thinking: true }, on.fake).completeJson({ system: 's', user: 'u' });
  assert.equal(on.bodies[0].chat_template_kwargs, undefined);
  // Hosted providers never get the setting.
  const hosted = capture([okReply()]);
  await new SchemaLLMClient({ provider: 'openai', apiKey: 'k' }, hosted.fake).completeJson({ system: 's', user: 'u' });
  assert.equal(hosted.bodies[0].chat_template_kwargs, undefined);
});

test('a server that rejects the template setting is asked again without it', async () => {
  const c = capture([new Response(JSON.stringify({ error: { message: 'unknown field chat_template_kwargs' } }), { status: 400 }), okReply()]);
  assert.deepEqual(await new SchemaLLMClient(local, c.fake).completeJson({ system: 's', user: 'u' }), { ok: true });
  assert.equal(c.bodies.length, 2);
  assert.equal(c.bodies[1].chat_template_kwargs, undefined);
});
