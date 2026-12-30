import {
  readPreference,
  savePreference,
} from "../../core/storage/preferences.ts";

/** Текстовые поля и флаг Sage, которые можно восстановить из хранилища вкладки. */
interface DraftFields {
  text: string;
  subject: string;
  sage: boolean;
}

// Drafts are scoped to a board or thread. File objects stay in this tab.
/** Управляет черновиками и вложениями для каждой доски и треда в текущей вкладке. */
export class ComposerView {
  private readonly events = new AbortController();
  private readonly form: HTMLFormElement;
  private readonly limit: number;
  private readonly error: (message: string) => void;
  private readonly text;
  private readonly subject;
  private readonly sage;
  private readonly images;
  private readonly previews;
  private readonly attachments;
  private readonly urls: string[];
  private route = "";
  private readonly drafts;

  /** Подключает выбор файлов, вставку изображений, Ctrl+Enter и сохранение ввода. */
  public constructor(
    form: HTMLFormElement,
    limit: number,
    error: (message: string) => void,
  ) {
    this.form = form;
    this.limit = limit;
    this.error = error;
    this.text = form.querySelector<HTMLTextAreaElement>("[name=text]")!;
    this.subject = form.querySelector<HTMLInputElement>("[name=subject]")!;
    this.sage = form.querySelector<HTMLInputElement>("[name=sage]")!;
    this.images = form.querySelector<HTMLInputElement>("[name=images]")!;
    this.previews = document.createElement("div");
    this.previews.className = "attachments";
    this.images.after(this.previews);
    this.attachments = new Map<string, File[]>();
    this.urls = [];
    this.images.addEventListener(
      "change",
      () => {
        this.add(Array.from(this.images.files ?? []));
        this.images.value = "";
      },
      { signal: this.events.signal },
    );
    document.addEventListener(
      "paste",
      (event) => {
        if (
          form.inert ||
          this.form.hidden ||
          !this.route ||
          event.defaultPrevented
        )
          return;
        if (
          event.target instanceof Element &&
          event.target.closest("input,textarea,[contenteditable]") &&
          !form.contains(event.target)
        )
          return;
        const items = Array.from(event.clipboardData?.files || []).filter(
          (file) => file.type.startsWith("image/"),
        );
        if (!items.length) return;
        event.preventDefault();
        this.add(items);
      },
      { signal: this.events.signal },
    );
    form.addEventListener(
      "keydown",
      (event) => {
        if (
          event.ctrlKey &&
          event.key === "Enter" &&
          !event.repeat &&
          !event.isComposing
        ) {
          event.preventDefault();
          if (!form.querySelector<HTMLButtonElement>("#submit")!.disabled)
            form.requestSubmit();
        }
      },
      { signal: this.events.signal },
    );
    this.drafts = new Map<string, DraftFields>();
    form.addEventListener("input", () => this.save(), {
      signal: this.events.signal,
    });
  }

  /** Пересоздаёт миниатюры и освобождает временные URL предыдущего набора. */
  private display() {
    this.urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
    this.previews.replaceChildren();
    for (const [index, file] of this.files().entries()) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.title = "Убрать " + file.name;
      remove.setAttribute("aria-label", remove.title);
      const thumb = document.createElement("img");
      thumb.src = URL.createObjectURL(file);
      this.urls.push(thumb.src);
      remove.append(thumb, " ×");
      remove.onclick = () => {
        this.files().splice(index, 1);
        this.display();
      };
      this.previews.append(remove);
    }
  }

  /** Возвращает текущий список файлов активного черновика. */
  public files() {
    return this.attachments.get(this.route) || [];
  }

  /** Добавляет весь набор после проверки типа файлов и общего количества вложений. */
  private add(incoming: File[]) {
    if (!incoming.length || !this.route || this.form.hidden) return;
    if (this.files().length + incoming.length > this.limit)
      return this.error("Максимум картинок на пост — " + this.limit);
    if (incoming.some((f) => !f.type.startsWith("image/")))
      return this.error("Выберите изображение");
    this.attachments.set(this.route, [...this.files(), ...incoming]);
    this.display();
  }

  /** Вставляет ссылку на пост в позицию курсора и возвращает фокус в редактор. */
  public quote(no: number) {
    this.text.setRangeText(
      `>>${no}\n`,
      this.text.selectionStart,
      this.text.selectionEnd,
      "end",
    );
    this.save();
    this.text.focus();
  }

  /** Запоминает поля формы в памяти и пытается сохранить их до закрытия вкладки. */
  private save() {
    if (!this.route) return;
    const draft = {
      text: this.text.value,
      subject: this.subject.value,
      sage: this.sage.checked,
    };
    this.drafts.set(this.route, draft);
    savePreference("sessionStorage", "p2ch:draft:" + this.route, draft);
  }

  /** Сохраняет предыдущую форму и восстанавливает черновик и миниатюры выбранного маршрута. */
  public open(key: string) {
    if (this.route === key) return;
    this.save();
    this.route = key;
    let draft = this.drafts.get(key);
    if (!draft && key) {
      draft = readPreference<DraftFields | undefined>(
        "sessionStorage",
        "p2ch:draft:" + key,
        undefined,
      );
    }
    this.text.value = draft?.text || "";
    this.subject.value = draft?.subject || "";
    this.sage.checked = !!draft?.sage;
    this.display();
  }

  /** Удаляет опубликованный черновик по ключу, сохраняя форму другого маршрута. */
  public clear(key: string) {
    this.attachments.delete(key);
    this.drafts.delete(key);
    savePreference("sessionStorage", "p2ch:draft:" + key, undefined);
    if (key === this.route) {
      this.form.reset();
      this.display();
    }
  }

  /** Фиксирует поля, список файлов и направление перехода до начала асинхронной отправки. */
  public snapshot() {
    const data = new FormData(this.form);
    return {
      key: this.route,
      subject: this.subject.value.trim(),
      text: this.text.value.trim(),
      sage: this.sage.checked,
      files: this.files().slice(),
      gotoThread: data.get("goto") === "thread",
    };
  }

  /** Отключает ввод, освобождает временные URL и удаляет ссылки на выбранные файлы. */
  public destroy() {
    this.events.abort();
    this.urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
    this.previews.remove();
    this.attachments.clear();
  }
}
