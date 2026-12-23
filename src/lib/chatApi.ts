export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface StreamOptions {
  message?: string;
  history: ChatMessage[];
  agentId?: string;
  scenarioId?: string;
  isOpening?: boolean;
  signal?: AbortSignal;
  onChunk: (text: string) => void;
}

export async function streamChat({
  message,
  history,
  agentId,
  scenarioId,
  isOpening,
  signal,
  onChunk
}: StreamOptions): Promise<void> {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, history, agentId, scenarioId, isOpening }),
    signal
  });

  if (!response.ok) {
    throw new Error(`Chat request failed (${response.status})`);
  }

  const mediaType = response.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== 'text/event-stream') {
    throw new Error('Chat did not return a streaming response.');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Streaming is not supported in this environment.');
  }

  const decoder = new TextDecoder();
  const frameBoundary = /\r?\n\r?\n/;
  let buffer = '';
  let receivedText = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        throw new Error('Chat disconnected before completing its answer.');
      }

      buffer += decoder.decode(value, { stream: true });
      let boundary = frameBoundary.exec(buffer);

      while (boundary) {
        const frame = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        let eventName = 'message';
        const dataLines: string[] = [];

        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
        }

        if (eventName === 'error') {
          throw new Error('Chat could not complete the answer. Try again.');
        }
        if (eventName === 'done') {
          if (!receivedText) throw new Error('Chat returned an empty answer.');
          return;
        }
        if (eventName === 'chunk') {
          let content: unknown;
          try {
            content = JSON.parse(dataLines.join('\n'))?.content;
          } catch {
            throw new Error('Chat returned an invalid streaming message.');
          }
          if (typeof content !== 'string') {
            throw new Error('Chat returned an invalid streaming message.');
          }
          if (content) {
            receivedText = true;
            onChunk(content);
          }
        }
        boundary = frameBoundary.exec(buffer);
      }
    }
  } finally {
    const cancellation = reader.cancel().catch(() => {});
    reader.releaseLock();
    await cancellation;
  }
}
