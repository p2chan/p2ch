/** Создаёт DOM-элемент и записывает текст через textContent без разбора HTML. */
export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Помечает ссылку для навигации без перехвата оболочкой Freenet. */
export function link(href: string, text: string) {
  const node = element("a", "", text);
  node.href = href;
  node.dataset.freenetNoIntercept = "true";
  return node;
}
