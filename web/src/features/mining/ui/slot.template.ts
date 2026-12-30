const REELS = 8;

/** Статическая разметка автомата. Реплики и данные постов вставляются через textContent. */
export const TEMPLATE = `
  <div class="slot-machine">
    <div class="slot-rays" aria-hidden="true"></div>
    <div class="slot-gloom" aria-hidden="true"></div>
    <div class="slot-face" aria-hidden="true"></div>
    <div class="slot-cabinet">
      <div class="slot-lamps" aria-hidden="true">${"<i></i>".repeat(9)}</div>
      <div class="slot-reels" aria-hidden="true">${"<span>?</span>".repeat(REELS)}</div>
      <div class="slot-bar" aria-hidden="true"><i></i><u></u></div>
      <button class="slot-lever" type="button" aria-label="Дёрнуть рычаг">
        <svg width="30" height="88" viewBox="0 0 30 88" aria-hidden="true" stroke="var(--slot-ink)" stroke-linejoin="round">
          <path d="M0 74h10v14H0z" fill="var(--slot-handle-base)" stroke-width="3" />
          <path d="M8 78L22 18" stroke-width="10" />
          <path d="M8 78L22 18" stroke="var(--slot-handle)" stroke-width="4" />
          <circle cx="22" cy="12" r="10" fill="var(--slot-knob)" stroke-width="3" />
          <circle cx="19" cy="9" r="2.5" fill="var(--slot-gleam)" stroke="none" />
        </svg>
      </button>
    </div>
  </div>
  <div><button class="slot-go file-link" type="button">Крутить</button> <button class="slot-shake file-link" type="button" hidden>Потрясти</button> <span class="slot-time"></span></div>
  <div class="slot-say"></div>
  <div class="slot-result" aria-live="polite" aria-atomic="true"></div>`;
