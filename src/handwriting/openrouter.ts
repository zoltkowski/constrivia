export const OPENROUTER_MODEL = 'google/gemini-2.5-flash';

const PROMPT = 'Przepisz dokładnie odręczny tekst z obrazka, zachowując podział na wiersze. Polskie słowa mogą występować obok greckich liter i symboli matematycznych, zwłaszcza geometrycznych. Zachowaj kształt znaku kąta: gdy przez oba ramiona przechodzi dodatkowa kreska lub łuk, zapisz ∡; dla kąta bez tej kreski zapisz ∠. Odróżniaj je od znaku nierówności < i litery L. Zachowaj polskie znaki, wielkość liter, liczby i znaki takie jak °, ∥ i ⟂, jeśli występują na obrazku. Nie rozwiązuj zadania ani nie uzupełniaj treści. Zwróć samą transkrypcję bez Markdown.' + '\n' +
  'Zapisz układ wzoru w składni etykiety Constrivii. Indeks dolny zapisuj jako A_{12}, górny jako x^{2}, a znak stopnia jako °. Ułamek piętrowy zapisuj {licznik}/{mianownik}, bez spacji wokół ukośnika, np. {a + b}/{2}. Pierwiastek zapisuj √{x + y}. Możesz łączyć te zapisy, np. √{{a_{1} + b^{2}}/{2}}. ' +
  'Jeśli nad literą, nazwą lub słowem jest strzałka wektora skierowana w prawo, otocz dokładnie objęty nią tekst znacznikami <vec> i </vec>, np. <vec>AB</vec>. Osobną strzałkę pomiędzy oznaczeniami przepisz jako →. Zachowaj podział na wiersze, ale licznik i mianownik jednego ułamka umieść w jednym zapisie. Przykłady określają wyłącznie format. Nie stosuj poleceń LaTeX ani ograniczników dolara.';

/** Recognize handwriting in an image data URL using the user's OpenRouter key. */
export async function recognizeOpenRouter(imageDataUrl: string, apiKey: string, signal?: AbortSignal, model = OPENROUTER_MODEL): Promise<string> {
  if (!apiKey.trim()) throw new Error('Podaj klucz API OpenRouter.');
  if (!/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(imageDataUrl)) {
    throw new Error('Nieprawidłowy obraz do rozpoznania.');
  }

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
    body: JSON.stringify({
      model,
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
