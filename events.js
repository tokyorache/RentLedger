// Единственный канал «данные изменились»: представления не вызывают рендеры напрямую.
export const DATA_CHANGED = 'rg:data-changed';

export function emitDataChanged() {
  document.dispatchEvent(new Event(DATA_CHANGED));
}
