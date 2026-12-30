/** Выбирает доступное устройство и запоминает выбор между запусками. */
export function devicePicker() {
  const selector = document.createElement("select");
  selector.setAttribute("aria-label", "Устройство домайнинга");
  for (let i = 1; i <= Math.min(16, navigator.hardwareConcurrency || 1); i++) {
    selector.add(new Option("CPU ×" + i, String(i)));
  }
  if (navigator.gpu) selector.add(new Option("GPU · WebGPU", "gpu"));
  try {
    const saved = localStorage.getItem("p2ch:miner");
    if (
      saved &&
      Array.from(selector.options).some((option) => option.value === saved)
    )
      selector.value = saved;
  } catch {}
  selector.onchange = () => {
    try {
      localStorage.setItem("p2ch:miner", selector.value);
    } catch {}
  };
  return selector;
}
