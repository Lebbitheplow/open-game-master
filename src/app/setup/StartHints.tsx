"use client";

import { CopyLine } from "@/components/CopyLine";
import type { ScanResult } from "@/app/setup/SetupParts";
import { useT } from "@/lib/locale";
import type { MessageKey } from "@/lib/messages-logic";
import { FULL_RULES_WINDOW, storyNeeds, windowFlag } from "@/lib/story-window";

const HARDWARE_GUIDE = "https://github.com/Lebbitheplow/open-game-master/blob/main/docs/text-backends.md#hardware-for-a-local-model";

// What the scan found this machine can run, as the desktop app's Story AI
// screen says it (src/lib/model-registry/hardware.ts storytellerFit).
function machineLine(
  t: (key: string, vars?: Record<string, string | number>) => string,
  machine: NonNullable<ScanResult["machine"]>,
): MessageKey | string {
  switch (machine.fit) {
    // The command below names the Q8_0 file; a smaller card holds a smaller
    // quantization whole, never one that spills into system memory.
    case "recommended":
      return machine.quant && machine.quant !== "Q8_0"
        ? `This machine (${machine.summary}) holds the default storyteller whole at ${machine.quant}: the first command below, with its ${machine.quant} file in place of Q8_0.`
        : `This machine (${machine.summary}) holds the default storyteller whole: the first command below.`;
    case "minimum":
      return t("This machine ({summary}) has room for the 16 GB tier: the Qwen4-35B-A3B command below, or the gpt-oss-20b one.", { summary: machine.summary });
    case "below":
      return t("This machine ({summary}) has less than the 16 GB of graphics memory a local storyteller needs. Use an API key or an agent program, or run the model on a bigger computer and give its address under Somewhere else.", { summary: machine.summary });
    default:
      return t("This server could not measure a graphics card on this machine. A local storyteller needs at least 16 GB of graphics memory.");
  }
}

// What to run when nothing answered. The commands match the README's.
export function StartHints({ inContainer, machine }: { inContainer: boolean; machine: ScanResult["machine"] | null }) {
  const t = useT();
  return (
    <details className="reveal rounded-lg border border-stone-800 bg-stone-950/40 px-3 py-2">
      <summary className="cursor-pointer text-sm text-stone-300">{t("How do I start one?")}</summary>
      <div className="mt-3 space-y-3 text-xs text-stone-400">
        {inContainer ? (
          <p className="su-note">
            {t("This server runs in a container, so it looks for your model server on the host as host.docker.internal. Start the server on the host listening on 0.0.0.0, not only 127.0.0.1.")}
          </p>
        ) : null}
        {machine ? <p className="text-stone-300">{machineLine(t, machine)}</p> : null}
        <p>
          {storyNeeds(t)}
          {t(" The commands below start the default storyteller with ")}
          <code>-c {windowFlag(FULL_RULES_WINDOW)}</code>
          {t(", the least that plays the full rules.")}
        </p>
        <div>
          <span className="mb-1 block">{t("llama.cpp with the default storyteller (Qwen3.6-35B-A3B, 64K window):")}</span>
          <CopyLine
            text={`llama-server -m Qwen3.6-35B-A3B-Q8_0.gguf -c 65536 --jinja --flash-attn on --cache-type-k q8_0 --cache-type-v q8_0 --temp 0.7 --top-p 0.95 --top-k 20 --min-p 0.0 --port 8001 --alias qwen3.6-35b${inContainer ? " --host 0.0.0.0" : ""}`}
            label={t("llama-server command")}
          />
        </div>
        <div>
          <span className="mb-1 block">{t("llama.cpp on a 16 GB card (Qwen4-35B-A3B at UD-IQ2_XXS, both of its files in one folder):")}</span>
          {/* The flags of the 16 GB section of docs/text-backends.md: a slot
              for the turn, one for the readers' long instructions and one for
              short calls, on one 96K window, which holds one tool list in and
              out of a fight. The rules are kept in the slots folder and put
              back from it, where losing them had the whole prompt read again
              (about 2 minutes on a BC-250). */}
          <CopyLine
            text={`llama-server -m Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf --alias qwen4-35b -c 98304 -np 3 --kv-unified --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU -ngl 99 -fa on -ctk q8_0 -ctv q8_0 -b 2048 -ub 1024 --ctx-checkpoints 7 -cms 5632 --slot-save-path slots --jinja --reasoning off --temp 0.7 --top-p 0.95 --top-k 20 --min-p 0.01 --presence-penalty 1.5 --port 8001${inContainer ? " --host 0.0.0.0" : ""}`}
            label={t("llama-server command for a 16 GB card")}
          />
          <span className="mt-1 block">
            {t("On a Mac, a Ryzen AI Max or any machine whose graphics share system memory, add --cache-ram 0.")}
          </span>
          <span className="mt-1 block">
            {t("Make a folder named slots where you run it, with about 3 GB free: the rules are kept there, so a turn does not read them all again.")}
          </span>
        </div>
        <div>
          <span className="mb-1 block">{t("Or gpt-oss-20b on a 16 GB card, for an older llama.cpp or shorter turns:")}</span>
          <CopyLine
            text={`llama-server -m gpt-oss-20b-MXFP4.gguf -c 65536 --jinja --flash-attn on --cache-type-k q8_0 --cache-type-v q8_0 --reasoning-budget 1024 --port 8001 --alias gpt-oss-20b${inContainer ? " --host 0.0.0.0" : ""}`}
            label={t("llama-server command for gpt-oss-20b")}
          />
        </div>
        <p>
          {t("Use the latest llama.cpp release: the CUDA build for an NVIDIA card, the Vulkan build for AMD (ROCm also works on supported cards) and Intel Arc, the macOS build on Apple silicon. The same flags work on Windows, Linux and macOS.")}
        </p>
        <p>
          {t("A local model needs at least 16 GB of graphics memory; below that, use an API key or an agent program. ")}
          <a href={HARDWARE_GUIDE} target="_blank" rel="noreferrer" className="text-amber-200 underline">
            {t("What each size of card runs")}
          </a>
          .
        </p>
        <p>
          {t("Ollama, LM Studio, vLLM or any server with OpenAI-style tool calls works too: start it, then press Look again.")}
        </p>
      </div>
    </details>
  );
}
