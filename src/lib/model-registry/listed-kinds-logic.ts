// What an inference server's own model list says each model is for. Most
// OpenAI-compatible servers say nothing but an id; the hosted ones that serve
// every kind of model on one list do say, each in its own field. Their word
// outranks a guess from the name. Pure, so scripts/test-model-listings.mjs
// feeds it recorded answers.

export type ListedKind = "text" | "image" | "speech" | "transcription";

export type ListedEntry = Record<string, unknown>;

const isRecord = (value: unknown): value is ListedEntry => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// The rows of GET /models: OpenAI's { data: [...] }, Ollama's { models: [...] }
// or a bare array, which is how Together AI answers.
export function listedEntries(json: unknown): ListedEntry[] {
  const list = Array.isArray(json) ? json : isRecord(json) ? (Array.isArray(json.data) ? json.data : json.models) : null;
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

// Together AI's `type` and DeepInfra's `metadata.tags`. A word that is not
// here says nothing: Mistral answers type "base" for models that chat.
const KIND_WORDS: Record<string, ListedKind | "other"> = {
  chat: "text",
  language: "text",
  code: "text",
  image: "image",
  "image-gen": "image",
  audio: "speech",
  tts: "speech",
  stt: "transcription",
  transcribe: "transcription",
  embed: "other",
  embedding: "other",
  moderation: "other",
  rerank: "other",
  video: "other",
  "video-gen": "other",
};

const words = (value: unknown): string[] => (Array.isArray(value) ? value.filter((word): word is string => typeof word === "string") : []);

// Whether the server says this model does that kind of work; null when it
// does not say.
export function entrySays(entry: ListedEntry, kind: ListedKind): boolean | null {
  // OpenRouter's shape, which its lookalikes copy.
  const makes = words(isRecord(entry.architecture) ? entry.architecture.output_modalities : entry.output_modalities);
  if (makes.length) return makes.includes(kind);
  const said = [...(typeof entry.type === "string" ? [entry.type] : []), ...words(isRecord(entry.metadata) ? entry.metadata.tags : null)]
    .map((word) => KIND_WORDS[word])
    .filter(Boolean);
  return said.length ? said.includes(kind) : null;
}
