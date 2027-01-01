import { MAX_IMAGE_BYTES, MAX_IMAGES } from "../../proto.ts";

const MAX_SIDE = 1600;
const MIN_SIDE = 100;

/** Подготавливает вложения в пределах лимитов контракта по количеству и общему размеру. */
export class ImageCompressor {
  /** Масштабирует изображение с сохранением пропорций и подставляет белый фон для JPEG. */
  private static encode(
    bitmap: ImageBitmap,
    side: number,
    type: string,
    quality: number,
  ) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d")!;
    if (type === "image/jpeg") {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, quality),
    );
  }

  /** Подбирает размер и качество WebP или JPEG под бюджет файла в байтах. */
  private static async compressImage(file: File, budget: number) {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error(`Не удалось прочитать картинку ${file.name}`);
    });
    const probe = await this.encode(bitmap, 1, "image/webp", 0.8);
    const type = probe?.type === "image/webp" ? "image/webp" : "image/jpeg";
    let side = Math.min(MAX_SIDE, Math.max(bitmap.width, bitmap.height));
    while (side >= 1) {
      let size = Infinity;
      for (const quality of [0.85, 0.7]) {
        const blob = await this.encode(bitmap, side, type, quality);
        if (blob && blob.size <= budget)
          return new Uint8Array(await blob.arrayBuffer());
        size = blob?.size || Infinity;
      }
      if (side <= MIN_SIDE) break;
      side = Math.max(
        MIN_SIDE,
        Math.floor(
          side * Math.min(0.92, Math.max(0.5, Math.sqrt(budget / size))),
        ),
      );
    }
    throw new Error(`Не удалось сжать картинку ${file.name}`);
  }

  /** Делит оставшийся бюджет между файлами и сохраняет исходный порядок вложений. */
  public static async compress(files: File[]) {
    if (files.length > MAX_IMAGES)
      throw new Error(`Можно приложить не больше ${MAX_IMAGES} картинок`);
    const images: Uint8Array[] = [];
    let left = MAX_IMAGE_BYTES;
    for (const [index, file] of files.entries()) {
      const image = await this.compressImage(
        file,
        Math.floor(left / (files.length - index)),
      );
      images.push(image);
      left -= image.length;
    }
    return images;
  }
}
