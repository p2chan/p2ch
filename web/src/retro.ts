const COUNT = 20;
const DURATION = 12000;
const SIZE = 88;

export function toggleFlyingImages(host: HTMLElement) {
  const running = host.querySelector(".flying");
  if (running) {
    running.remove();
    return;
  }
  const layer = document.createElement("div");
  layer.className = "flying";
  layer.ariaHidden = "true";
  const images = Array.from({ length: COUNT }, () => document.createElement("i"));
  layer.append(...images);
  host.append(layer);
  const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  const draw = () => {
    if (!layer.isConnected) return;
    const time = performance.now() - start;
    if (time > DURATION) {
      layer.remove();
      return;
    }
    const turn = isCalm ? 0 : time / 1000;
    images.forEach((image, index) => {
      const x = (Math.sin(turn * 2 + index * 0.25 + 1.6) + 1) / 2;
      const y = (Math.cos(turn + index * 0.24 + 0.24) + 1) / 2;
      image.style.transform = `translate(${x * (innerWidth - SIZE)}px, ${y * (innerHeight - SIZE)}px)`;
    });
    requestAnimationFrame(draw);
  };
  draw();
}
