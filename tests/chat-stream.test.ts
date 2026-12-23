import test from 'node:test';
import assert from 'node:assert/strict';
import { streamChat } from '../src/lib/chatApi.ts';

const encoder = new TextEncoder();
const frames = 'event: chunk\r\ndata: {"content":"Sofía"}\r\n\r\nevent: done\r\ndata: {}\r\n\r\n';

function eventStream(parts: Uint8Array[], onCancel?: () => void) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      if (!onCancel) controller.close();
    },
    cancel: onCancel
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

async function request(response: Response, read: (pending: Promise<void>, chunks: string[]) => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => response;
  const chunks: string[] = [];
  try {
    await read(streamChat({ message: 'QA sintética', history: [], onChunk: text => chunks.push(text) }), chunks);
  } finally {
    globalThis.fetch = original;
  }
}

test('accepts fragmented UTF-8 and CRLF events and closes on done', async () => {
  const bytes = encoder.encode(frames);
  let cancelled = false;
  await request(eventStream(Array.from(bytes, byte => Uint8Array.of(byte)), () => { cancelled = true; }),
    async (pending, chunks) => {
      await pending;
      assert.deepEqual(chunks, ['Sofía']);
      assert.equal(cancelled, true);
    });
});

test('rejects a successful HTML fallback before reading the response body', async () => {
  await request(new Response('<html>Aplicación</html>', { headers: { 'Content-Type': 'text/html' } }),
    async (pending, chunks) => {
      await assert.rejects(pending, /did not return a streaming response/);
      assert.deepEqual(chunks, []);
    });
});

test('reports premature EOF even after partial text', async () => {
  await request(eventStream([encoder.encode('event: chunk\ndata: {"content":"Parcial"}\n\n')]),
    async (pending, chunks) => {
      await assert.rejects(pending, /disconnected before completing/);
      assert.deepEqual(chunks, ['Parcial']);
    });
});

test('reports an empty terminal response', async () => {
  await request(eventStream([encoder.encode('event: done\ndata: {}\n\n')]),
    async (pending) => assert.rejects(pending, /empty answer/));
});

test('reports malformed JSON without surfacing the response payload', async () => {
  await request(eventStream([encoder.encode('event: chunk\ndata: QA private detail\n\n')]),
    async (pending) => assert.rejects(pending, /^Error: Chat returned an invalid streaming message\.$/));
});

test('raises a generic error when the server announces an upstream failure', async () => {
  await request(eventStream([encoder.encode('event: error\ndata: {"message":"QA private detail"}\n\n')]),
    async (pending) => assert.rejects(pending, error => error instanceof Error && /could not complete/.test(error.message) && !error.message.includes('QA private')));
});
