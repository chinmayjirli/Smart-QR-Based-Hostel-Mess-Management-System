import { BarcodeDetector, prepareZXingModule } from "barcode-detector/ponyfill";

const locateSelfHostedWasm = (path: string, prefix: string): string => {
  if (path.endsWith(".wasm")) {
    return "/wasm/zxing_reader.wasm";
  }
  return `${prefix}${path}`;
};

export async function decodeQrFromImageFile(file: File): Promise<string> {
  await prepareZXingModule({
    overrides: { locateFile: locateSelfHostedWasm },
    fireImmediately: true,
  });

  const detector = new BarcodeDetector({ formats: ["qr_code"] });
  const bitmap = await createImageBitmap(file);
  try {
    const results = await detector.detect(bitmap);
    const raw = results[0]?.rawValue?.trim() ?? "";
    if (!raw) {
      throw new Error("No QR code found in the selected image.");
    }
    return raw;
  } finally {
    bitmap.close();
  }
}
