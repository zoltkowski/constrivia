export const OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite';

const PROMPT = 'Przepisz dokładnie odręczny tekst z obrazka, zachowując podział na wiersze. Polskie słowa mogą występować obok greckich liter i symboli matematycznych, zwłaszcza geometrycznych. Rozróżniaj symbol kąta ∠ (np. ∠ABC), znak nierówności < i literę L. Zachowaj polskie znaki, wielkość liter, liczby i znaki takie jak °, ∥ i ⟂, jeśli występują na obrazku. Nie rozwiązuj zadania ani nie uzupełniaj treści. Zwróć samą transkrypcję bez Markdown.';

/** Recognize handwriting in an image data URL using the user's OpenRouter key. */
export async function recognizeOpenRouter(imageDataUrl: string, apiKey: string, signal?: AbortSignal): Promise<string> {
  if (!apiKey.trim()) throw new Error('Podaj klucz API OpenRouter.');
  if (!/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(imageDataUrl)) {
    throw new Error('Nieprawidłowy obraz do rozpoznania.');
  }

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ] }],
    }),
    signal,
  });

  if (!response.ok) {
    // Avoid exposing provider response bodies, which may contain request details.
    if (response.status === 401 || response.status === 403) throw new Error('OpenRouter odrzucił klucz API.');
    if (response.status === 402) throw new Error('Brak środków na koncie OpenRouter.');
    if (response.status === 429) throw new Error('OpenRouter ograniczył liczbę żądań. Spróbuj ponownie później.');
    throw new Error(`Błąd OpenRouter (HTTP ${response.status}).`);
  }

  let data: unknown;
  try { data = await response.json(); } catch { throw new Error('Nieprawidłowa odpowiedź OpenRouter.'); }
  const content = (data as { choices?: Array<{ message?: { content?: unknown } }> } | null)?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('OpenRouter nie zwrócił rozpoznanego tekstu.');
  return content.trim();
}
