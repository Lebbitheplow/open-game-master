// English voices and q8 weights from onnx-community/Kokoro-82M-v1.0-ONNX.
// Pin both the revision and each digest. Only these assets can be installed.
export const REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";

export type KokoroAsset = { file: string; bytes: number; sha256: string; url?: string };

// The phonemizer and the MP3 encoder come with the model instead of from
// package.json. phonemizer's build embeds eSpeak NG (GPL-3.0-or-later) and
// lamejs is LAME (LGPL-3.0): installed as dependencies, both would ship
// inside every Docker image and app of this MIT project. Fetched by the host
// from npm's published files, they never do. Saved as .mjs so Node reads them
// as ES modules wherever the speech volume sits.
const RUNTIME: KokoroAsset[] = [
  { file: "runtime/phonemizer.mjs", url: "https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js", bytes: 1322380, sha256: "193481f474f7c1ea81df3195d18b45df8ef7254dbdccb3f193d60215c4897bec" },
  { file: "runtime/lamejs.mjs", url: "https://cdn.jsdelivr.net/npm/@breezystack/lamejs@1.2.7/dist/lamejs.js", bytes: 259508, sha256: "1c5f944911ccf2f6e29ab36c2e568363210ab16f50c0d76077060f40ecf91d28" },
];

export const ASSETS: KokoroAsset[] = [
  ...RUNTIME,
  { file: "onnx/model_quantized.onnx", bytes: 92361116, sha256: "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478" },
  { file: "tokenizer.json", bytes: 3497, sha256: "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34" },
  { file: "voices/af_alloy.bin", bytes: 522240, sha256: "c4a6b876047fd7fb472edf4ebd63cfac7c3b958a7cae7c106e8f038ca6308c45" },
  { file: "voices/af_aoede.bin", bytes: 522240, sha256: "4a004c33430762e2461eedb2013fad808ef4ab3121f5300f554476caf58d8361" },
  { file: "voices/af_bella.bin", bytes: 522240, sha256: "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b" },
  { file: "voices/af_heart.bin", bytes: 522240, sha256: "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b" },
  { file: "voices/af_jessica.bin", bytes: 522240, sha256: "a240a5e3c15b43563d6e923bdca8ef5613a23471d9b77653694012435df23bd8" },
  { file: "voices/af_kore.bin", bytes: 522240, sha256: "9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e" },
  { file: "voices/af_nicole.bin", bytes: 522240, sha256: "cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a" },
  { file: "voices/af_nova.bin", bytes: 522240, sha256: "18778272caa0d0eebaea251c35fd635f038434f9eee5e691d02a174bd328414f" },
  { file: "voices/af_river.bin", bytes: 522240, sha256: "00a2bcf82b1d86e8f19902ede58c65ccf6c0e43b44b7d74fad54e5d8933c9c30" },
  { file: "voices/af_sarah.bin", bytes: 522240, sha256: "4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a" },
  { file: "voices/af_sky.bin", bytes: 522240, sha256: "4435255c9744f3f31659e0d714ab7689bf65d9e77ec1cce060f083912614f0b9" },
  { file: "voices/am_adam.bin", bytes: 522240, sha256: "162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716" },
  { file: "voices/am_echo.bin", bytes: 522240, sha256: "3968b92c3c4cd1c4416dbded36c13eaa388a90d5788d02a13e4d781f5f8cf3c3" },
  { file: "voices/am_eric.bin", bytes: 522240, sha256: "e8b5be17edd1e3636901ce7598baafe2dc8dd8ff707a0c23bf9e461add7e2832" },
  { file: "voices/am_fenrir.bin", bytes: 522240, sha256: "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43" },
  { file: "voices/am_liam.bin", bytes: 522240, sha256: "52403be32fd047c6a44517cb0bcd6b134f2a18baa73e70ef41651e0eab921ade" },
  { file: "voices/am_michael.bin", bytes: 522240, sha256: "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1" },
  { file: "voices/am_onyx.bin", bytes: 522240, sha256: "da5d135b424164916d75a68ffb4c2abce3d7d5ccc82dd1ee6cf447ce286145e6" },
  { file: "voices/am_puck.bin", bytes: 522240, sha256: "fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0" },
  { file: "voices/am_santa.bin", bytes: 522240, sha256: "61150cf726ab6c5ed7a99f90a304f91f5a72c00c592e89ec94e5df11c319227a" },
  { file: "voices/bf_alice.bin", bytes: 522240, sha256: "08afa6ba24da61ea5e8efa139e5aadc938d83f0a6da5a900adaf763ac1da5573" },
  { file: "voices/bf_emma.bin", bytes: 522240, sha256: "669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73" },
  { file: "voices/bf_isabella.bin", bytes: 522240, sha256: "3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f" },
  { file: "voices/bf_lily.bin", bytes: 522240, sha256: "5e0ee32ebe64a467124976b14e69590746f1c4ce41a12b587a50c862edfea335" },
  { file: "voices/bm_daniel.bin", bytes: 522240, sha256: "6b3194bbceffb746733cbc22c8f593dd44e401a71d53895a2dca891bc595a1e8" },
  { file: "voices/bm_fable.bin", bytes: 522240, sha256: "f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1" },
  { file: "voices/bm_george.bin", bytes: 522240, sha256: "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc" },
  { file: "voices/bm_lewis.bin", bytes: 522240, sha256: "b8f671cef828c30e66fdf0b0756a76bba58f6bb3398cbbf27058642acbcedb97" },
];
export function kokoroAssetUrl(asset: KokoroAsset): string {
  return asset.url ?? "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/" + REVISION + "/" + asset.file;
}

export const VOICES = ASSETS.filter(({ file }) => file.startsWith("voices/")).map(({ file }) => file.slice(7, -4));
export const TOTAL_BYTES = ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
