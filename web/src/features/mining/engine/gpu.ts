import { blake3 } from "@noble/hashes/blake3.js";
import type { Sample } from "./mining.model.ts";

const groups = 8192;
const width = 128;
const batch = groups * width;

/** Выполняет вычисления через WebGPU и сверяет результаты с реализацией клиента. */
export class GpuMiner {
  /** Формирует WGSL-код для фиксированного формата данных p2ch. */
  private static shader() {
    let words = [
      ...Array.from({ length: 8 }, (_, i) => "params[" + i + "]"),
      "lo",
      "hi",
      ...Array<string>(6).fill("0u"),
    ];
    const rounds = [];
    for (let round = 0; round < 7; round++) {
      for (let j = 0; j < 8; j++) {
        const [a, b, c, d] = [0, 1, 2, 3].map(
          (k) => "v[" + (4 * k + ((j + k * (j >> 2)) % 4)) + "]",
        );
        rounds.push(`
          ${a} += ${b} + ${words[2 * j]}; ${d} = rotate(${d} ^ ${a}, 16u);
          ${c} += ${d}; ${b} = rotate(${b} ^ ${c}, 12u);
          ${a} += ${b} + ${words[2 * j + 1]}; ${d} = rotate(${d} ^ ${a}, 8u);
          ${c} += ${d}; ${b} = rotate(${b} ^ ${c}, 7u);`);
      }
      words = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8].map(
        (i) => words[i],
      );
    }
    return `
      struct Hits { count: atomic<u32>, offsets: array<u32, 256> }
      @group(0) @binding(0) var<storage, read> params: array<u32, 10>;
      @group(0) @binding(1) var<storage, read_write> hits: Hits;
      fn rotate(x: u32, n: u32) -> u32 { return (x >> n) | (x << (32u - n)); }
      @compute @workgroup_size(${width})
      fn main(@builtin(global_invocation_id) index: vec3<u32>) {
        let lo = params[8] + index.x;
        let hi = params[9] + select(0u, 1u, lo < params[8]);
        var v = array<u32, 16>(
          0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au, 0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u,
          0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au, 0u, 0u, 40u, 11u);
        ${rounds.join("\n")}
        // Every valid post already has 18 zero bits. Keep lane zero for display.
        if (index.x == 0u || ((v[0] ^ v[8]) & 0x00c0ffffu) == 0u) {
          let pos = atomicAdd(&hits.count, 1u);
          if (pos < 256u) { hits.offsets[pos] = index.x; }
        }
      }`;
  }

  /** Передаёт отчёты до отмены через signal. Освобождает устройство при остановке и при ошибке. */
  public static async mine(
    id: Uint8Array,
    signal: AbortSignal,
    report: (sample: Sample) => void,
    shuffle: { value: number },
  ) {
    const adapter = await navigator.gpu?.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) throw new Error("WebGPU недоступен. Выберите CPU.");
    if (signal.aborted) return;
    const device = await adapter.requestDevice();
    const destroy = () => device.destroy();
    signal.addEventListener("abort", destroy, { once: true });
    try {
      if (signal.aborted) return;
      const pipeline = await device.createComputePipelineAsync({
        layout: "auto",
        compute: {
          module: device.createShaderModule({ code: this.shader() }),
          entryPoint: "main",
        },
      });
      const usage = GPUBufferUsage;
      const size = 257 * 4;
      const params = device.createBuffer({
        size: 40,
        usage: usage.STORAGE | usage.COPY_DST,
      });
      const hits = device.createBuffer({
        size,
        usage: usage.STORAGE | usage.COPY_SRC | usage.COPY_DST,
      });
      const read = device.createBuffer({
        size,
        usage: usage.COPY_DST | usage.MAP_READ,
      });
      const bind = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [params, hits].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      });
      const input = new Uint8Array(40);
      input.set(id);
      const counter = new DataView(input.buffer);
      let next = 0n,
        generation = -1,
        attempts = 0,
        last = performance.now();
      let best: Uint8Array = new Uint8Array(32).fill(255),
        like: Uint8Array | undefined;
      while (!signal.aborted) {
        if (generation !== shuffle.value) {
          generation = shuffle.value;
          crypto.getRandomValues(input.subarray(32));
          next = counter.getBigUint64(32, true);
        }
        counter.setBigUint64(32, next, true);
        device.queue.writeBuffer(params, 0, input);
        const encoder = device.createCommandEncoder();
        encoder.clearBuffer(hits);
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bind);
        pass.dispatchWorkgroups(groups);
        pass.end();
        encoder.copyBufferToBuffer(hits, 0, read, 0, size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const results = new Uint32Array(read.getMappedRange().slice(0));
        read.unmap();
        if (!results[0] || results[0] > 256)
          throw new Error("Ошибка вычисления WebGPU");
        let hash: Uint8Array | undefined;
        for (const offset of results.subarray(1, results[0] + 1)) {
          counter.setBigUint64(32, next + BigInt(offset), true);
          hash = blake3(input);
          if (offset && (hash[0] || hash[1] || hash[2] & 192))
            throw new Error("WebGPU: результат не прошёл проверку");
          const diff = hash.findIndex((byte, i) => best[i] !== byte);
          if (!like || (diff >= 0 && hash[diff] < best[diff])) {
            best = hash;
            like = input.slice(32);
          }
        }
        next += BigInt(batch);
        attempts += batch;
        if (hash && like && performance.now() - last >= 100) {
          report({ best, like, last: hash, attempts });
          last = performance.now();
        }
      }
    } finally {
      signal.removeEventListener("abort", destroy);
      destroy();
    }
  }
}
