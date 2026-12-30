import { blake3 } from "@noble/hashes/blake3.js";

const SLICE = 100;
const BATCH = 500;

const scope = self as unknown as { onmessage: (event: MessageEvent) => void; postMessage: (message: unknown) => void };
const input = new Uint8Array(40);
const counter = new DataView(input.buffer);
let best = new Uint8Array(32).fill(0xff);
let like = new Uint8Array(8);

function isSmaller(hash: Uint8Array) {
  const index = hash.findIndex((byte, at) => byte !== best[at]);
  return index >= 0 && hash[index] < best[index];
}

function shake() {
  crypto.getRandomValues(input.subarray(32));
}

function mine() {
  let last = best;
  for (const end = performance.now() + SLICE; performance.now() < end; ) {
    for (let i = 0; i < BATCH; i++) {
      counter.setUint32(32, counter.getUint32(32) + 1);
      last = blake3(input) as Uint8Array<ArrayBuffer>;
      if (last[0] <= best[0] && isSmaller(last)) {
        best = last as Uint8Array<ArrayBuffer>;
        like = input.slice(32);
      }
    }
  }
  scope.postMessage({ best, like, last });
  setTimeout(mine);
}

scope.onmessage = ({ data }) => {
  shake();
  if (data === "shake") return;
  input.set(data);
  mine();
};
