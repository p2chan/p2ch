import { defineConfig } from "vite";

const node = "http://127.0.0.1:7510";

export default defineConfig({
  base: "./",
  assetsInclude: ["**/*.wasm"],
  build: {
    rolldownOptions: {
      checks: { circularDependency: true },
      /** Прерывает сборку при циклическом импорте и передаёт остальные предупреждения сборщику. */
      onwarn(warning, warn) {
        if (warning.code === "CIRCULAR_DEPENDENCY")
          throw new Error(warning.message);
        warn(warning);
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    proxy: { "/v1": { target: node, ws: true, headers: { origin: node } } },
  },
});
