import { OPENROUTER_MODEL } from '../handwriting/openrouter';

const preference = 'geometry.openRouterOcrModel';

export function getOpenRouterOcrModel(): string {
  try { return localStorage.getItem(preference) || OPENROUTER_MODEL; }
  catch { return OPENROUTER_MODEL; }
}

type CatalogModel = {
  id: string;
  name?: string;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string; request?: string };
};

function price(value: string | undefined, scale = 1): string {
  if (!value?.trim()) return '—';
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? `$${Number((amount * scale).toPrecision(6))}` : '—';
}

export function setupOpenRouterOcrModels(select: HTMLSelectElement, status: HTMLElement, isEnglish: () => boolean) {
  const saved = getOpenRouterOcrModel();
  if (saved !== OPENROUTER_MODEL) select.add(new Option(saved, saved));
  select.value = saved;
  let loaded = false;
  let loading = false;
  let models: CatalogModel[] = [];
  function showDetails() {
    const pricing = models.find(model => model.id === select.value)?.pricing;
    status.textContent = Number(pricing?.request) > 0
      ? `${price(pricing?.request)} ${isEnglish() ? 'fixed fee per request' : 'stałej opłaty za żądanie'}`
      : '';
  }
  select.addEventListener('change', () => {
    try { localStorage.setItem(preference, select.value); } catch {}
    showDetails();
  });
  return async () => {
    if (loaded || loading) return;
    loading = true;
    status.textContent = isEnglish() ? 'Loading the model catalog…' : 'Pobieranie katalogu modeli…';
    try {
      const response = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('OpenRouter catalog unavailable');
      const catalog: { data: CatalogModel[] } = await response.json();
      models = catalog.data.filter(model => typeof model.id === 'string' &&
        model.architecture?.input_modalities?.includes('image') &&
        model.architecture?.output_modalities?.includes('text'));
      if (!models.length) throw new Error('Empty vision model catalog');
      models.sort((a, b) => Number(b.id === OPENROUTER_MODEL) - Number(a.id === OPENROUTER_MODEL) ||
        (a.name || a.id).localeCompare(b.name || b.id));
      const selected = select.value;
      select.replaceChildren(...models.map(model => new Option(
        `${model.name || model.id} · ${price(model.pricing?.prompt, 1e6)} / ${price(model.pricing?.completion, 1e6)}`, model.id
      )));
      if (models.some(model => model.id === selected)) select.value = selected;
      loaded = true;
      showDetails();
    } catch {
      status.textContent = isEnglish() ? 'Model catalog unavailable. Try reopening Settings.' : 'Katalog modeli jest niedostępny. Otwórz ustawienia ponownie, aby ponowić próbę.';
    } finally {
      loading = false;
    }
  };
}
