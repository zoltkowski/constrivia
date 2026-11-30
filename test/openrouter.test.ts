import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPENROUTER_MODEL, recognizeOpenRouter } from '../src/handwriting/openrouter';

describe('OpenRouter handwriting recognition', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends the image and Polish geometry prompt and returns the text', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: '  ∠ABC = 90°  ' } }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    expect(await recognizeOpenRouter('data:image/png;base64,YQ==', ' key ', controller.signal)).toBe('∠ABC = 90°');
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer key');
    expect(options.signal).toBe(controller.signal);
    const body = JSON.parse(options.body);
    expect(body.model).toBe(OPENROUTER_MODEL);
    expect(body.messages[0].content[0].text).toContain('∠');
    expect(body.messages[0].content[0].text).toContain('∡');
    expect(body.messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,YQ==' } });
  });

  it('reports API failures and malformed responses without leaking the key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 401 }).mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [] }) }));
    await expect(recognizeOpenRouter('data:image/png;base64,YQ==', 'secret')).rejects.toThrow('klucz API');
    await expect(recognizeOpenRouter('data:image/png;base64,YQ==', 'secret')).rejects.toThrow('nie zwrócił');
  });

  it('validates inputs before sending', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(recognizeOpenRouter('data:image/png;base64,YQ==', ' ')).rejects.toThrow('klucz API');
    await expect(recognizeOpenRouter('https://example.com/image.png', 'key')).rejects.toThrow('obraz');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
