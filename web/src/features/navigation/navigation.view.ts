/** Управляет просмотром вложений и позицией прокрутки. */
export class NavigationView {
  private readonly events = new AbortController();
  private readonly list = document.querySelector<HTMLElement>("#posts")!;
  private active = "";
  private positions: Record<string, number> = {};
  private restore = false;

  /** Подключает клавиатурное управление просмотром вложений. */
  public constructor() {
    document.addEventListener(
      "keydown",
      (event) => {
        if (!this.active || event.defaultPrevented || event.isComposing) return;
        if (
          event.target instanceof Element &&
          event.target.closest("input,textarea,select,[contenteditable]")
        )
          return;
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (!["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
        const thumbs = [...this.list.querySelectorAll("article .thumb")];
        const index = thumbs.findIndex(
          (thumb) => thumb.getAttribute("aria-expanded") === "true",
        );
        if (index < 0) return;
        event.preventDefault();
        for (const thumb of thumbs)
          thumb.setAttribute("aria-expanded", "false");
        if (event.key === "Escape") return;
        const next =
          thumbs[
            (index + (event.key === "ArrowRight" ? 1 : -1) + thumbs.length) %
              thumbs.length
          ];
        next.setAttribute("aria-expanded", "true");
        next.scrollIntoView({ block: "center" });
      },
      { signal: this.events.signal },
    );
  }

  /** Отключает клавиатурные команды. */
  public destroy() {
    this.events.abort();
  }

  /** Запоминает позицию прокрутки при смене маршрута. */
  public visit(route: string) {
    if (route === this.active) return;
    if (this.active) this.positions[this.active] = scrollY;
    this.active = route;
    this.restore = true;
  }

  /** Восстанавливает прокрутку после появления постов. */
  public rendered() {
    if (this.restore && this.list.querySelector("article")) {
      this.restore = false;
      scrollTo(0, this.positions[this.active] || 0);
    }
  }
}
