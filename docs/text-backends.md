# Text backends

A campaign's Story AI panel picks the provider and model that tell its story.
Narration streams in as the model writes it on every provider. The preferred
backend is llama.cpp's `llama-server` (the app's defaults point at it); the
legacy Ollama-native "Local" provider and any OpenAI-compatible server keep
working.

## The recommended GM model: Qwen3.6-35B on llama.cpp

The app looks for llama-server (llama.cpp) on `http://127.0.0.1:8001/v1`
first. No model is named in the code: a server that lists exactly one chat
model runs it with the model field left blank, and with several the admin
picks one (the guided setup, or Admin > Text model defaults). The model these
settings are tuned for is base Qwen3.6-35B-A3B Q8 with a 64K context and
Qwen's recommended non-thinking samplers; it needs about 28 GB of graphics
memory at Q4, and a 16 GB card runs Qwen4-35B-A3B at UD-IQ2_XXS instead, or
gpt-oss-20b ([Hardware for a local model](#hardware-for-a-local-model)). A short default context silently
truncates the long GM prompt (party sheets, scene, story summary), which
makes the model loop; the 64K window is what fixes that. Direct llama-server
run:

```bash
llama-server -m Qwen3.6-35B-A3B-Q8_0.gguf \
  -c 65536 --jinja \
  --flash-attn on --cache-type-k q8_0 --cache-type-v q8_0 \
  --temp 0.7 --top-p 0.8 --top-k 20 --min-p 0.0 \
  --port 8001 --alias qwen3.6-35b
```

`--jinja` enables tool calling, which the dice engine and every sheet
mutation depend on. In llama-server's router mode the same settings live in
the model's preset INI instead of flags. Settings to replicate on any server:
**context 65536, temperature 0.7, top-p 0.8, top-k 20, min-p 0,
presence_penalty 0**, plus tool calling enabled and a way to turn reasoning
on for tool calls. If the server runs with `--api-key`, set
`OPENAI_COMPAT_API_KEY` in `.env.server`. Then point the app at the server
(admin panel or `OPENAI_COMPAT_BASE_URL`). Only an admin chooses backend
addresses: a player's campaign always runs on the server's, and only an
admin's own campaign can set another in its Story AI panel. When the admin
changes the server's address or model, the campaigns that were on the old one
move with it; a campaign with an address of its own keeps it, and one that
picked another model on the same server keeps the model.

llama.cpp is the server we recommend, and the one the guided setup's hints
and the desktop app set up. Ollama, LM Studio, vLLM and other servers are
supported. Ollama renders the chat with its own code rather than the model's
template, has no reasoning budget, and ships some models with a presence
penalty that suppresses tool calls (the app now sends 0). Qwen3.5 9B
on Ollama called no tool in the six town turns it finished, narrating or
writing nothing instead; llama-server, sent the same request for the same
model at the same Q4_K_M quant, called them.

The guided setup connects an Ollama on the server's own machine through
Ollama's API (the "Local" provider), which takes the context window with
every call: the model's own, up to 64K
([Local models](#local-models-legacy-local-provider-ollama)). Its
OpenAI-compatible endpoint ignores a window sent with the request and runs
every model at Ollama's own context length, 4K on a card under 24 GB, too
small to narrate. To point the app at `http://127.0.0.1:11434/v1` by hand
anyway, use the same 35B model committed as a Modelfile with the context and
samplers baked in, model `qwen3.6-dm`:

```bash
ollama pull qwen3.6:35b-a3b-q8_0
ollama create qwen3.6-dm -f models/qwen3.6-dm.Modelfile
```

### Context window

The storyteller needs a context window of at least 64K tokens to play the full
rules; smaller windows are not supported. The full tool set alone is about 28K
tokens for a party of four, and a turn uses it only when it leaves at least 32K
of the window for the GM's instructions, the story and the reply
([model-tuning-logic.ts](../src/lib/dm/model-tuning-logic.ts)). Every request
is fitted to the window the backend really has
([request-fit.ts](../src/lib/dm/request-fit.ts)):

| Window | What plays |
|---|---|
| 64K (`-c 65536`) | the full rules and the full tool set with a long transcript: the only setup Open Game Master supports and tests |
| under 64K | not supported or tested: a turn falls back to a trimmed or compact tool set and the rules that ride with it, and below about 24K a turn is refused with a note naming the fix |

The model pickers leave a storyteller with a smaller window off their lists; it
can still be typed in by hand. llama-server reports its
window on `/props`, read at the start of each turn. On Ollama's own API the
app sets the window itself. Ollama's OpenAI-compatible endpoint and most
other servers report none, so a table plans for 16K and lets the server
decide: set `OPENAI_COMPAT_CONTEXT` to the window the server runs. **Test backend** (the guided setup, and Admin > Text model defaults)
says which window a campaign on that backend gets and whether it is enough.
Hosted models take their window from the model catalog, and the model pickers
leave out a model whose window is too small to narrate.

### Tool calls need thinking mode

This is the setting that matters most for a working table, and it is not obvious.
Under the long GM prompt, qwen3.6-35b in non-thinking mode surfaces tool calls only
about one turn in five: it narrates fights instead of starting an encounter, asks a
player to roll in prose instead of calling `request_roll`, and generally stops
driving the engines. With reasoning enabled it calls tools reliably.

The app handles this per request, so you do not configure it on the server:

- It sends `chat_template_kwargs: { enable_thinking: true }` on the **tool-decision**
  model calls only, and keeps the **final narration** call non-thinking so it still
  streams to players smoothly.
- Every other call (campaign setup, the story arc, the helpers that read a reply)
  asks for no thinking in so many words. A model that thinks by default (Qwen3.5 on a
  stock llama-server) otherwise spent the whole 4,096-token reply of the setup call
  thinking and wrote nothing.
- The calls that plan the story arc also carry a JSON schema of the reply they
  expect (`response_format` with a `json_schema`; `format` on Ollama), which
  llama.cpp turns into a grammar, so a plan cannot come back as broken JSON. A
  server that refuses the field is asked again without it and is not sent it
  again until Open Game Master restarts; nothing needs setting up either way.
- A model the catalog says does not reason is not asked to think (it would only sample
  cooler for nothing). The Context panel's "Fitted to this model" lines say when that
  happened.
- Set `DM_THINKING=0` to force thinking off everywhere. That makes turns fast but tool
  calls unreliable; it is a fallback, not a normal mode.

### Reasoning budget and latency

Left uncapped, a reasoning-enabled decision call can occasionally spiral for minutes
on a hard turn: one call of a recorded campaign thought all 16,384 tokens of its
reply and said nothing, six minutes. Open Game Master caps every thinking call at
4,096 tokens (`DM_THINKING_BUDGET`; `0` for none), where only a runaway meets it. A
llama-server whose model has a thinking switch (Qwen, Gemma) is sent that budget
with each call, with the words that end the thought, and goes on to its answer in
the same call; the request's budget replaces the server's own for that call, so set
`DM_THINKING_BUDGET` to the smaller number if you want one. On any local server a
thought that streams past the budget is stopped and the call asked once more without
thinking, told to decide. A model that thinks by effort (gpt-oss) keeps its server's
own budget: cap it there at roughly 1024-2048 tokens
(llama-server's `--reasoning-budget`, or the equivalent key in the preset INI).
Expect the tradeoff: before 0.30.2, tool-decision calls ran about 50-100s and a full
turn about 1.5-3 minutes on a single local GPU, combat and multi-tool turns at the
longer end. Since 0.30.2 every call of a turn keeps the same prompt start (see the
prompt cache below) and gpt-oss is asked for low effort on every call, which about
halves a turn: gpt-oss-20b on the BC-250 played the town smoke at about 50 seconds a
turn instead of 100, and fight turns went from a median of 87 seconds to 38.

A small model (below) gets a budget from the app as well, for servers that have
none: once its thinking passes about 6,000 characters (some 1,500 tokens), the
call is cut off and asked again without thinking. Qwen3.5 9B on Ollama thought
18,700 characters on one turn and then answered nothing; its useful thinking ran
1,000 to 2,500.

### The prompt cache

Most of a turn's prompt is the same as the last turn's: the tool definitions and
the rules, 36K of the default 40K tokens. The app sends them first and unchanged,
as the system message, and the game state after them as a message of its own,
before the transcript. llama-server can then reuse that start from one turn to the
next, which matters most for Qwen3.5 and 3.6 (hybrid models) and Gemma (sliding
window): their cache can only be picked up again where a message begins, and while
the game state sat inside the system message every turn read the whole prompt
again. llama-server's default checkpoint settings are enough; nothing needs setting.

| First call of a turn | Before | Now |
|---|---|---|
| Qwen3.6-35B (the default), prompt reused | none of 40K tokens | 37K of 40K |
| Qwen3.6-35B at Q2, AMD BC-250 | about 145 s | 14 to 33 s |
| Qwen3.5 9B at Q4, AMD BC-250 | about 55 s | 13 to 26 s |

In a fight a local narrator is told what every round changes (the order, hit
points, places, slots and conditions) after the transcript, right before the
players' newest lines, so a blow does not have the transcript read again.

A fight has its own rules, which ride in a message of their own after the
rules, so the rules at the prompt's start stay the same in and out of a fight.
On a window of about 70K tokens or more the tool list does too: it holds the
tools of both sides, and a tool used on the wrong side refuses itself. There a
fight's start and end change nothing the server keeps. On a smaller window a
fight has its own tool list (the combined one would leave too little room for
the story), so the prompt's start changes when a fight begins and when it
ends, and the server reads the whole prompt once each time, in the middle of
the turn where the fight begins or ends. (Up to 0.35.1 each end of a fight read
the prompt twice, and the first turn of a campaign did too.)

A server that keeps what it has read does not read it again at all:

- **llama-server's memory cache** (`--cache-ram`, on by default at 8 GB) saves
  the prompt it is leaving and brings back the one it returns to, with nothing
  to set. Measured on Qwen3.5 9B: back to the rules of no fight after a fight
  took 1.3 seconds instead of 74. Leave it on unless the machine has no memory
  to spare.
- **Snapshots on disk** (`--slot-save-path /some/folder/`, with the trailing
  slash), for a machine whose memory is all spoken for. The app notices the
  flag and drives it (on a `--models-preset` router too): each prompt start is saved when the turn that read it
  ends, and restored before the call that needs it, at a fight's start and
  end, after the server restarts, and when another table has had the slot.
  Measured on the BC-250 with gpt-oss-20b: 0.6 seconds to save, 0.6 to 0.8 to
  restore, against 88 to 105 seconds to read the same 33K to 37K tokens. A
  snapshot is about 450 to 490 MB there, and the app keeps at most six of the
  rules per model in that folder, writing over the one used longest ago, and at
  most two of the story (below) for a server that loses checkpoints: eight files
  a model at most, and no table has more than three of them (its rules in and out
  of a fight, and its story). With this flag
  the app also sends a table's turns to one slot and its helper calls to
  another, so a helper call never takes the turn's prompt (it did, about once a
  session, and that turn read everything again).
  A server with two slots or more and no such flag is driven the same way, short
  of the saving: each table that plays keeps a slot of its own and the helpers
  the rest. With more tables than slots the server chooses.

A hybrid model (Qwen3.5, 3.6 and 4) can only go back to a checkpoint made while the
prompt was read, and llama-server throws a slot's oldest away first: the one at the
end of the rules. Its default keeps enough of them. A machine short of memory that
keeps few (`--ctx-checkpoints`; 63 MB each on Qwen4 35B) loses that one in a turn of
several calls, and the next turn reads everything again. The app notices, once (it asks
how much was kept, and stops the request when that is nothing and it has a snapshot to
put back), and from then on puts the rules back from a snapshot after each turn, so such a server
wants `--slot-save-path` too. What held on the BC-250 with Qwen4 35B at IQ2_XXS is
[the 16 GB command](#the-16-gb-tier-qwen4-35b-a3b); more slots or more checkpoints
ran it out of memory.

After each turn the app also reads ahead, on a server that has shown it keeps a
slot for the table. The app asks every custom address once, with the two requests
it already made to find the flag above, and the server qualifies when it answers
either of them as llama-server does: it refuses a made-up slot action by name
(`POST /slots/0?action=probe` answered `400` with "Invalid action", which is a
server started with `--slot-save-path`), or its `/props` reports `total_slots` of
two or more. Nothing else decides it: not the host, not the model's name, and not
`DM_PROMPT_SNAPSHOTS`. A custom address that answers neither way (another server,
a hosted service, a llama-server with one slot and no save path) is sent the
prompt in the order it always had and nothing ahead but the rules when they
change. The question is answered before a table's first prompt is built, so the
first turn after the app starts already has its order.

While the table reads, such a narrator is
sent what the next turn's prompt opens with, as far as it is known (the rules, a
fight's rules, the game state as it stands and the transcript up to the GM's last
reply), asking for one token. The server's checkpoint then stands where the turn's own
first call goes on from, so that call reads the date, what the players' newest lines
bring up and the lines themselves: a few hundred tokens where it read 7,500 to 24,000
on a recorded campaign. A turn that changed the state (a hero hurt, a purchase, a step
of the plan met) leaves it standing as the narrator read it: the lines that changed are
told after the transcript, under a heading that says they hold over the state above.
Once they pass 700 tokens, when a chapter's close or a long evening has the transcript
begin on another line, and when a fight begins or ends, the state is written afresh and
read again by this request, behind play. Over the 237 prompts sent ahead in a recorded
campaign that is 0.6 million tokens to read in place of 2.4 million. For a server that
loses checkpoints the snapshot is put back before the read-ahead, and a second one, of
the story, is written after a read-ahead that had more than 4,000 tokens to read (about
one turn in five), so the turns that follow go on from it; a turn whose prompt opens on what that file holds has it put back before
its first call, after a restart or another table's turn. A table still in its
lobby has its rules read once a hero sits at it, on a server with
`--slot-save-path` and while no other table on that server has played in the last
half hour; a table that goes back to its lobby, ends or is deleted is read ahead
no more, and what the app noted of its prompt (marks, never text) is dropped.
`DM_TURN_WARMUP=0` turns the read-ahead off; the prompt keeps its order.

`DM_PROMPT_SNAPSHOTS=0` leaves the flag unused.

Measured on the BC-250 with gpt-oss-20b (`scripts/smoke-local.mjs`, 2026-11-14,
seconds a turn, two campaigns one after the other on the same server):

| | 0.35.1 | First campaign, nothing saved yet | Second campaign |
|---|---|---|---|
| Town (8 turns) | 67 | 60 | 31 |
| Skirmish (9 turns) | 86 | 56 | 38 |
| Slowest turn, town | 199 | 134 | 71 |
| Slowest turn, skirmish | 263 | 155 | 64 |

What a turn still reads every time is the game state and the transcript, which
follow the rules: 3,000 to 5,000 tokens in a new campaign, 14 to 22 seconds
there.

### presence_penalty

Keep `presence_penalty` at 0 for the GM. A meaningful presence penalty under the long
prompt suppresses tool calls (the model paraphrases the tool in prose instead of
emitting it). The app pins `presence_penalty: 0` in every request so a server-side
preset penalty cannot break tool calling; if you drive the model from somewhere else,
set it to 0 there too.

The pin is written after the per-role sampling settings are applied, and no sampling
profile offers `presence_penalty`, so this cannot be reintroduced from a settings
screen. Breaking dice rolling should not be one checkbox away.

## Hardware for a local model

The storyteller runs on the GPU, and the GPU's memory decides which model plays:

| Graphics memory | Storyteller | File |
|---|---|---|
| about 45 GB or more | Qwen3.6-35B-A3B at Q8, recommended (above) | 38.5 GB |
| about 38 GB | Qwen3.6-35B-A3B at Q6 | 31.9 GB |
| about 28 GB (a 32 GB card) | Qwen3.6-35B-A3B at Q4_K_M | 22.2 GB |
| about 22 GB (a 24 GB card) | Qwen3.6-35B-A3B at UD-Q3_K_XL | 16.9 GB |
| 16 GB, the minimum | Qwen4-35B-A3B at UD-IQ2_XXS, recommended ([below](#the-16-gb-tier-qwen4-35b-a3b)) | 11.9 GB, and an 11.5 GB Engram file left on disk |
| 16 GB, the alternative | gpt-oss-20b, MXFP4 | 12.1 GB |
| under 16 GB | not supported | |

Graphics memory is a card's own memory or, on a machine whose CPU and GPU share
one pool (Apple silicon, AMD Ryzen AI Max), the share the system leaves the GPU: a
Mac needs 24 GB or more for the minimum. The desktop app recommends the tier that
fits the card whole. The 35B is a mixture of experts, so on a PC its experts can
wait in system memory (llama-server's `--n-cpu-moe`), and the app still lets a
bigger tier be picked that way, but every turn then reads its 35 to 40K token
prompt through system memory: a 16 GB card with 64 GB of system memory was once
recommended the 35B at Q8 like that, and its fights crawled (issue 954).
Qwen4-35B-A3B at UD-IQ2_XXS fits a 16 GB card whole, its Engram table read from
disk, and so does gpt-oss-20b. Qwen4 was measured only at 16 GB: a 24 GB card
and up keep the Qwen3.6-35B quantizations in the table, since Qwen4's larger
quantizations were not tested in Open Game Master.

Below the minimum is not supported, and problems there are not treated as bugs. A
smaller model may limp through a scene on the short rules (below), but it skips
rolls, attacks out of turn and narrates past the dice often enough that the table
stops trusting it. Use an API key, an agent program or a human Game Master on a
smaller machine instead. A card under 16 GB can still start Qwen4-35B-A3B with its
experts in system memory (llama-server's `--cpu-moe` or `--n-cpu-moe`), but every
prompt then goes through system memory and turns get slow: it is not recommended.

### The 16 GB tier: Qwen4-35B-A3B

Qwen4-35B-A3B is a mixture of experts with about 3 billion parameters active, so
even at a 2-bit quantization it plays the full rules with richer narration than
gpt-oss-20b. It needs a llama.cpp with Qwen4 support (ggml-org/llama.cpp pull
request 33626, architecture `qwen4exp`): use the latest llama.cpp release.

Each quantization comes as two files in a folder named after it, from
[unsloth/Qwen4-35B-A3B-GGUF](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF):
`Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf` (11.9 GB, the model) and
`Qwen4-35B-A3B-UD-IQ2_XXS-00002-of-00002.gguf` (11.5 GB, the "Engram" n-gram
embedding table). Put both in the same folder and point `-m` at the 00001 file;
llama.cpp loads the second itself. The Engram can stay on disk, which is what
`--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU` does:

```bash
llama-server -m Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf --alias qwen4-35b \
  -c 98304 -np 3 --kv-unified \
  --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU \
  -ngl 99 -fa on -ctk q8_0 -ctv q8_0 -b 2048 -ub 1024 \
  --ctx-checkpoints 7 -cms 5632 --slot-save-path /home/you/llama-slots/ \
  --jinja --reasoning off \
  --temp 0.7 --top-p 0.95 --top-k 20 --min-p 0.01 --presence-penalty 1.5 \
  --port 8001
```

- **`-c 98304`, with no cap per slot**: a window of about 70K tokens or more holds
  one tool list for in and out of a fight, so nothing at the prompt's start changes
  through a campaign and the server keeps what it read. Open Game Master reads the
  96K from `/props`; there is nothing to set in the app.
- **`-np 3 --kv-unified`**: three slots share that window. The app sends a table's
  turns to the first, the readers' long instructions to the second and short helper
  calls to the third, so none takes the story's prompt.
- **`--slot-save-path`**: a folder that exists, with about 3 GB free. Qwen4 can only
  go back to a checkpoint, and a turn of several calls loses the one at the end of
  the rules; the app puts the rules back from this folder while the table reads
  (see The prompt cache). Without it such a turn is followed by a full read, 105 to
  148 seconds on the BC-250.
- **`--ctx-checkpoints 7 -cms 5632`**: how many checkpoints a slot keeps (63 MB each)
  and how far apart. A machine with memory to spare can leave both out.
- **`--cache-ram 0` on unified memory** (Apple silicon, AMD Ryzen AI Max, small
  boards like the BC-250): llama-server's default 8 GB prompt cache in host
  memory comes out of the same memory the GPU uses, and it got a 12B model
  killed for lack of memory. On a discrete card leave it at the default.
- The app still sends `presence_penalty: 0` with every request (see
  presence_penalty above), which overrides the `--presence-penalty 1.5` here.

Which llama.cpp build to download, by machine (the same flags work on each):

| Machine | llama.cpp build |
|---|---|
| NVIDIA card, Windows or Linux | the CUDA build |
| AMD card, Windows or Linux | the Vulkan build (the one measured); ROCm (HIP) builds also work on supported cards |
| Intel Arc | the Vulkan build |
| Apple silicon | the macOS (Metal) build, with `--cache-ram 0` |

On Windows the same flags work, `mmap` included. A Mac shares its memory with
macOS, so a 16 GB Mac leaves too little for this tier: give the 16 GB tier a Mac
with 24 GB or more of unified memory.

The smaller UD-IQ1_M quantization (11.3 GB) reads prompts only about 25% faster
and costs accuracy, so it is not recommended.

Measured with `scripts/smoke-local.mjs` on the BC-250 (Vulkan, llama.cpp build
13623, commit 471dec17a), the full rules. Seconds a turn with these flags, leaving
out each scenario's first turn, which reads the rules once (28 turns over the
skirmish, the town, refusals and questions):

| | 0.48.1, four slots capped at 64K | 0.49.0 and the flags above |
|---|---|---|
| Median | 43 | 30 |
| Mean | 71 | 40 |
| Slowest | 272 | 67, and two of about 150 where the app learned that this server forgets |

The app and the flags belong together: 0.48.1 with these flags was slower than
before (349 seconds at worst).

How well each plays was counted on 0.48.1 (32 turns). A missed turn lacks the tool
call it needs; a refused call is one the engine turned down.

| Model | Missed turns | Refused calls | Seconds a turn: median, mean, worst | Notes |
|---|---|---|---|---|
| Qwen4-35B-A3B UD-IQ2_XXS | 2 of 32 | 5 | 52, 79, 272 | 0 errors, no planning leaked; 13.4 GB in use; richer narration |
| gpt-oss-20b MXFP4, `-c 65536 -np 2 --kv-unified` | 4 of 32 | 24 | 38, 54, 139 | leaked its planning into the narration twice |

Qwen4's slips in that run: it called Detect Magic a cantrip, and said Second
Wind works at 0 hit points. gpt-oss-20b (below) stays the alternative for 16 GB:
for a llama.cpp build too old for Qwen4, or for its shorter turns.

### The 16 GB alternative: gpt-oss-20b

OpenAI's gpt-oss-20b has 21 billion parameters with 3.6 billion active, so it plays
the full rules and the full tool set at the speed of a much smaller model. The file
is `gpt-oss-20b-MXFP4.gguf` from
[ggml-org/gpt-oss-20b-GGUF](https://huggingface.co/ggml-org/gpt-oss-20b-GGUF):

```bash
llama-server -m gpt-oss-20b-MXFP4.gguf \
  -c 65536 --jinja \
  --flash-attn on --cache-type-k q8_0 --cache-type-v q8_0 \
  --reasoning-budget 1024 \
  --port 8001 --alias gpt-oss-20b
```

Leave the sampling at llama.cpp's defaults, as it was measured. It reasons in a
channel of its own, which the app reads apart from the story; a tool call it starts
in the prose ("to=functions.request_roll") is cut before the table sees it. Its
window is cheap: half its layers look back only 128 tokens, so 64K at `q8_0` takes
about 1 GB beside the file.

Measured with `scripts/smoke-local.mjs` on the full rules: the town (eight turns that
travel, meet an innkeeper, persuade, buy, sneak and fight), the ford (five, with an
ambush) and the skirmish (nine, a fight over several rounds, each line spoken by
whoever is up). A check is missed when its turn lacks the tool call it needs; a slip
is something a player should never read (a recited turn order, a leaked call, a
repeated passage); an invented blow is a hit the narration lands that no tool rolled.

| Model, machine | Town (8 turns a run) | Ford (5) | Skirmish (9) | Seconds a turn |
|---|---|---|---|---|
| gpt-oss-20b, AMD BC-250 | 2 runs: 5 missed, 0 slips | 2 runs: 0, 0 | 4 runs: 6 missed, 0 slips | 90 to 160 |
| Qwen3.6-35B-A3B Q8, Framework Desktop (the default) | 2 runs: 0, 1 | (not rerun) | 5 runs: 2 missed, 0 slips | 135 to 205 |

The seconds a turn above were measured before 0.30.2 (2026-10-20); 0.30.2 about
halved them on a local narrator (see Reasoning budget and latency).

The Framework Desktop is an AMD Ryzen AI Max+ 395 with 128 GB shared by its
Radeon 8060S graphics; its real play on the default model took a median of 90
seconds a turn. The skirmish, a fight of identical lines, is where every model
slipped most. Before a player's turn ended where the table was told it ends
(pc_attack's approach and endTurn, a narration or the player's own words handing
the turn on), the same skirmish gave gpt-oss-20b 14 missed and 15 slips in five
runs, and the default model 8 and 7 in four: a turn the player had ended stayed
open, and the next player's words went to the same character. Two of gpt-oss's
six misses were replies llama.cpp threw away whole: when the reasoning budget
ends gpt-oss's thought and it writes on without opening its answer, llama.cpp's
parser refuses the reply (every build from the app's b10621 to the newest), and
the app now asks for it once more. Two of its town misses were a player acting
on another character's turn, which the GM rightly answered without an attack.
The town runs had no content pack, so the inn's shop opened bare; a general
store now always stocks everyday gear such as torches, rations and rope. One
run of the default model narrated a hit after the fight had ended, on a goblin
already dead; an attack roll with no fight running is now refused. No other run
narrated a blow that no tool landed. One gpt-oss skirmish run narrated an
ambush with no fight started, which began a turn late; an attack begun on the
party in prose is now read as a fight starting, and the GM is asked to start
it or to say that nobody attacked, so a misread threat costs a call, not a
fight.

Measured before those changes: the 35B at Q2 on the BC-250 played a fight about
as well as gpt-oss-20b (two skirmish runs: 1 missed, 3 slips), slower (130 to 190
seconds a turn), and with more slips around the town; gpt-oss-20b on the
Framework Desktop ran 110 to 190 seconds a turn. gpt-oss-20b was the 16 GB pick
for its speed and its memory until Qwen4-35B-A3B (above), and it still leaves room
for a picture model beside it on a bigger machine. Run it on a llama.cpp release
build: a fork built for another model's speculative decoding ended its streams
early and showed its reasoning.

### Below the minimum: short rules

A model with fewer than 16 billion parameters is played differently, with
nothing to set. The app reads the size from llama-server's `/v1/models`
(`meta.n_params`), from Ollama's `/api/show`, or else from the size the model's
name states (`qwen3.5-9b`, `gemma4:12b`), hosted or local alike. The Context
panel's "Fitted to this model" lines say when it applied. For such a model the
turn:

- carries short rules: a few plain numbered steps naming the core tools (about
  800 tokens, 330 more in a fight) instead of the full rules (6,000 to 9,000);
- offers the compact tool set at any window, with the rest one `more_tools` call
  away;
- leaves the server's dice markers out of the past narration it reads (a 9B model
  copied them into its prose instead of rolling).

`DM_BRIEF_RULES=0` in the environment plays a small model like any other, and
`DM_BRIEF_RULES=1` gives any model the short rules. Thinking stays on for the tool
calls. This keeps a small model at the table; it does not make one supported. What
was measured on the BC-250 below the minimum, for the record (the town, checks
missed of eight):

| Model, window | File | Rules | Town |
|---|---|---|---|
| Qwen3.5 9B Q8_0, 64K | 9.5 GB | short | 1 and 2 of 8 |
| Qwen3.5 9B Q4_K_M, 64K | 5.7 GB | short | 0 and 1 of 8 |
| Gemma 4 12B QAT UD-Q4_K_XL, 64K | 6.7 GB | short | 1 of 8 |
| Qwen3.5 9B UD-IQ3_XXS, 24K | 4.0 GB | short | 0 of 8 |

A small model is weakest on the battle map: it attacks out of turn and cannot count squares, so an
attack out of reach is refused with the square to walk to. Qwen3 14B, Qwen3.5 9B at
UD-IQ2_M and Ministral 3 14B missed more; Gemma 4 26B-A4B at UD-Q3_K_XL ran the
BC-250 out of memory.

### AMD BC-250

The BC-250 is the 16 GB box the minimum was measured on.

- The 16 GB of GDDR6 is shared by the CPU and the GPU. Set the VRAM carve-out low
  (512 MB) and let the GPU use the rest as GTT, with the kernel arguments
  `amdgpu.gttsize=14750 ttm.pages_limit=3776000`.
- Build llama.cpp for Vulkan: `cmake -B build -DGGML_VULKAN=ON && cmake --build build -j`
  (on Fedora the build also needs `spirv-headers-devel`). The HIP build failed for
  this GPU (gfx1013) at llama.cpp ff5a233. Qwen4 was measured on build 13623
  (commit 471dec17a).
- Run one model server at a time. A second one, or a service left enabled, runs the
  box out of memory and the kernel kills one of them.

Qwen4-35B-A3B there is the 16 GB command above with `--cache-ram 0` added:

```bash
llama-server -m Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf --alias qwen4-35b \
  -c 98304 -np 3 --kv-unified \
  --load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU \
  -ngl 99 -fa on -ctk q8_0 -ctv q8_0 -b 2048 -ub 1024 \
  --ctx-checkpoints 7 -cms 5632 --slot-save-path /home/you/llama-slots/ \
  --jinja --reasoning off \
  --temp 0.7 --top-p 0.95 --top-k 20 --min-p 0.01 --presence-penalty 1.5 \
  --cache-ram 0 --port 8001
```

It used 13.4 GB of the board's memory. gpt-oss-20b there, as it was measured:

```bash
llama-server -m gpt-oss-20b-MXFP4.gguf --alias gpt-oss-20b \
  -c 65536 -np 2 --kv-unified --jinja -ngl 99 \
  --flash-attn on --cache-type-k q8_0 --cache-type-v q8_0 \
  --reasoning-budget 1024 --cache-ram 0 \
  --slot-save-path /home/you/llama-slots/ \
  --port 8001
```

- With `--kv-unified` the `-c` is shared by all the slots. Without
  `--kv-unified-per-slot`, `/props` reports it whole for each: a GM turn and the
  app's helper calls running at once must fit in it together. A fight on the full
  rules runs to about 52K tokens.
- `--cache-ram 0` keeps llama-server from holding extra prompt cache in system
  memory, which on this box is the memory the model needs.
- `--slot-save-path` gives it the disk instead (see The prompt cache): the folder
  must exist, and the path ends with a slash. Allow about 3 GB. With it the app
  names the slot of every call, so a helper call never takes the story's.

## Local models (legacy "Local" provider, Ollama)

Supported; llama.cpp (above) is the recommended server. The legacy
Ollama-native provider was built around the Gemma 4
quantization-aware-trained (QAT, Q4_0) builds. The storyteller's minimum
([Hardware for a local model](#hardware-for-a-local-model)) holds here too: the
E2B, E4B and 12B are below 16 billion parameters and play only on the short
rules, which is not supported for the storyteller, though any of them serves as
the utility model for summaries:

| Tag | Download |
|---|---|
| `gemma4:e2b-it-qat` | 4.3 GB |
| `gemma4:e4b-it-qat` | 6.1 GB |
| `gemma4:12b-it-qat` | 7.2 GB |
| `gemma4:26b-a4b-it-qat` | 16 GB |
| `gemma4:31b-it-qat` | 19 GB |

The app asks Ollama for the model's own context window, up to 64K (32K for
a model under 16 billion parameters); `LOCAL_TEXT_CONTEXT` sets another.
Gemma 4 uses sliding-window attention for most layers, so its KV cache stays
small even past that: the 12B measured ~7.6 GB of RAM with 50K+ tokens of
story in context.

The 26B is a mixture-of-experts model, so it writes at close to a small
model's speed. Give it 24 GB of memory or more, and more again where pictures
are painted on the same machine.

Two things the server does on this provider:

- Thinking is off unless a call asks for it (`think`), so a model that can
  reason spends its reply on the story. A model with no thinking channel
  refuses the field, and the call is made again without it.
- A model whose chat template has no tool calls refuses a call that offers
  tools, and the call is made again without them.

## Choosing a model: the catalog and discovery

Every model field in Admin > Text model defaults lists what its backend
serves right now, with a line under each row about what the model can do.
The list is help, not a gate: **Type a model id…** takes any id, a model
pulled or released after this version shipped is picked the same way, and a
campaign's chosen model is never swapped for another because a list
changed. Three sources feed the pickers (src/lib/model-registry):

- **The backend's own list.** Ollama is asked `/api/tags` and `/api/show`
  (each model's window and whether it calls tools, which outrank the
  catalog); an OpenAI-compatible server or hosted provider is asked
  `/v1/models`, with the key saved for that host and no other; the agent
  programs use their own discovery (Codex's `model/list`, opencode's
  `/api/model` on a private server, Grok's `models` command, Claude Code's
  `initialize` answer). An
  OpenAI-compatible images API is asked `/v1/models` and kept to its picture
  models. No model is named in the code: nothing is preselected that the
  backend does not list, and a backend that lists exactly one chat model
  runs it with the model field left blank (a llama-server started with one
  model, an Ollama with one pull). The picker shows this machine's memory
  and GPU (from ComfyUI's `/system_stats` when one is running) and keeps
  off the list the models that cannot run the storyteller: no tool calls,
  no text, or more weights than the machine can hold. One click shows them.
- **The model catalog**, from [models.dev](https://models.dev): context
  windows, tool calling, reasoning, modalities, prices and deprecations for
  the models each provider serves. The server starts from a bundled copy,
  caches a fresh one beside the database (`data/model-catalog.json`) and
  refreshes it once a day in the background; offline it keeps serving the
  copy it has. The catalog is data read field by field, never code, and it
  never writes to any setting. `ODM_MODEL_CATALOG=off` stops the fetch
  ([configuration.md](configuration.md)); `node scripts/refresh-model-snapshot.mjs`
  rewrites the bundled copy for a release.
- **This server's own tests.** Each **Test backend** result is remembered
  per host and model (no key, no address) and shown beside the model.

`scripts/test-no-model-ids.mjs` keeps it that way: it fails on any string
literal in `src/` that is a model ID in the bundled catalog, apart from the
models ODM downloads and runs itself and the few still waiting to come out.

The catalog's word on a model decides the flags: a model that writes no text
or takes no tool calls is marked unfit for the storyteller, a deprecated one
warns before its provider retires it, a small window warns that the table
will forget turns, and a chosen model its backend no longer lists says so.
An id the catalog has never heard of is simply unknown, and runs as typed.
The same catalog sets the prompt budget: a hosted provider reached by URL
(OpenRouter, DeepSeek, Groq and the rest) packs against the model's catalog
window, capped at 128K like OpenAI; an Ollama model packs against the window
Ollama reports for it, or the catalog's row for the same weights.

A campaign's Story AI panel shows the catalog's line under its model fields
too (no backend is asked, no key is involved).

## Connect a server

The default llama-server setup above uses this provider. Switch a story's
provider to **Connect a server** in the Text Model panel to point it at any
OpenAI-compatible backend: llama.cpp, LM Studio, vLLM, TabbyAPI, KoboldCpp, a
remote Ollama, **OpenRouter** or **TrustedRouter**. Enter:

- **Backend URL**: the server's address, as a bare host
  (`http://127.0.0.1:8080`), a versioned base (`.../v1`) or the whole
  `.../chat/completions` endpoint.
- **Model**: the name the server knows its model by. For OpenRouter, an id
  from [openrouter.ai/models](https://openrouter.ai/models). For TrustedRouter
  (`https://api.trustedrouter.com/v1`), an id from
  [its model list](https://api.trustedrouter.com/v1/models).
- **API key**: only where the server asks for one. Most local servers do not;
  OpenRouter and TrustedRouter do.

### OpenAI and other strict vendor APIs

"OpenAI-compatible" covers two different things: a local server that ignores
fields it does not recognise, and a vendor API that answers 400 for any
unrecognised argument. ODM's request body grew around the former, so the
fields that make the local Qwen preset behave are the ones OpenAI rejects.
The backend URL decides which body gets sent
(`describeEndpoint` in `src/lib/dm/sampling-logic.ts`):

| | local server | OpenRouter, TrustedRouter | OpenAI |
|---|---|---|---|
| `top_k`, `min_p`, `repeat_penalty` | sent | stripped | stripped |
| `chat_template_kwargs` (thinking mode) | sent | sent | not sent |
| output cap field | `max_tokens` | `max_tokens` | `max_completion_tokens` |
| `presence_penalty: 0` | sent | sent | not sent |

For OpenAI, set the **Backend URL** to `https://api.openai.com/v1`, the
**Model** to whatever you pay for, and paste your key in the **API key**
field (or set `OPENAI_COMPAT_API_KEY`). Nothing else needs changing.

Two things follow from that one field:

- **Pictures are covered too.** Choose **OpenAI** as the Images backend and
  pick its picture model there; with no image key configured anywhere,
  renders go out on this same key: it is the same account, just a different
  API. See [image-generation.md](image-generation.md). Local image generation is
  untouched: ComfyUI and the FLUX workers work exactly as before.
- **The window is 128K.** No vendor API reports its context size, so an
  unknown endpoint packs against a 16K default. OpenAI is known by name
  instead: every chat model it still sells has at least 128K of room, so the
  prompt packs against 128,000 tokens (the retired `gpt-3.5` and 8K/32K
  `gpt-4` models keep their real, smaller sizes). The newest models hold more
  than that, but the prompt is billed by the token here, so ODM stops at the
  floor they share; set `OPENAI_COMPAT_CONTEXT` to go higher or lower.
- **In the apps the key belongs to the device, not to a campaign.** A world
  hosted by the desktop or Android app takes its key once, on the app's
  **Story AI** screen. Every campaign on that device follows it, including
  the ones made before the key was added, and changing the model there
  changes it everywhere. The campaign's Setup tab shows the choice and keeps
  only what is the campaign's own: pictures on or off, their shape and speed,
  and passage length.

**Processing speed.** On `api.openai.com` each model role (the storyteller,
the utility model) can ask for OpenAI's paid Fast tier, about twice the
price per token, under **Admin > Text model defaults**. It is offered for
any named model: which models have the tier is not read from their names.
The reply's `service_tier` says what ran ("priority" or "fast", or
"default" when OpenAI ran the call at standard speed and billed it so), and
a model that refuses the field has it dropped and runs at standard speed;
the line under the setting says which happened on the last call.

Reasoning models (the gpt-5.x and o-series lines) reject `temperature`
outright. That is handled rather than fatal: the 400 names the field, ODM
drops it and retries, and the turn lands with its tool calls intact. The
dropped field is remembered for that model for the life of the process, so
the one wasted round trip is paid once rather than on every turn; a sampling
profile of **ODM default** with no per-role temperature avoids it entirely.

**The GPT-6 line** reasons by default, and on Chat Completions that cannot
be combined with function tools. No route is chosen from a model's name,
which would go stale with the next model OpenAI ships: every model's first
tool call goes to Chat Completions, and the 400 OpenAI answers when a model
cannot carry tools there names the way it can ("To use function tools, use
/v1/responses or set reasoning_effort to 'none'."). ODM reads that answer
(`scripts/lib/openai-tool-route.mjs`, shared with the admin panel's **Test
backend**), switches to the route it names, and retries the same call:

- **the Responses API** (`/v1/responses`) when the refusal offers it, with
  the model's reasoning left on. It carries tools for every model that
  needs it, including the ones that refuse `"none"`. A model whose refusal
  offers both, as `gpt-6-sol` and `gpt-6-luna` do, therefore runs here.
- **Chat Completions with `reasoning_effort: "none"`** when that is all the
  refusal offers.

The route is remembered for the model on that server for the life of the
process, so the refused call (about a second, nothing billed) is paid once
per model after each restart, not on every turn. A call is never switched
back to a route it was already refused on, so two refusals that contradict
each other end the turn with the second one's message. The same learning
applies to any OpenAI-compatible proxy that relays those errors.

The Responses route (`src/lib/openai-responses.ts`) translates the table's
transcript and tool definitions on the way out and the reply on the way
back, so the GM loop never learns which transport answered. Nothing is
stored on OpenAI's side (`store: false`); the model reasons afresh over each
tool result, which OpenAI allows.

What never happens is the quiet alternative: a 400 that mentions reasoning
or the Responses API is not read as "this server has no function calling",
and neither is any tool refusal from `api.openai.com`, so the turn fails
with OpenAI's own message rather than being retried without tools and
narrated with no `request_roll` and no engines.

Two of those rows are why a paid key works. Reasoning models dropped
`max_tokens` in favour of `max_completion_tokens`, and they reject
`presence_penalty` outright; `chat_template_kwargs` is how ODM asks llama.cpp
and vLLM for thinking mode, and a vendor API has no chat template to pass it
to. The thinking request is simply not made against OpenAI, which costs
nothing there: it exists because Qwen is an unreliable tool caller without it,
not because the GM needs it.

Anything ODM does not recognise by host is treated as a permissive local
server. If such a backend turns out to be strict, the first 400 that names a
field is handled rather than failing the turn: that one field is dropped and
the request is retried, up to three times, and the drop is logged. Tool
support is deliberately excluded from that path, because a backend without
function calling is already handled by the retry-without-tools fallback.

Note that the GM leans on tools heavily, so a model with weak function
calling will narrate past its dice no matter which backend serves it.

A key can stay out of the panels: leave the field blank and set
`OPENROUTER_API_KEY` (with `OPENROUTER_MODEL` to name a model) for OpenRouter,
or `OPENAI_COMPAT_API_KEY` for the admin's own server. `OPENAI_COMPAT_BASE_URL`
and `OPENAI_COMPAT_MODEL` name the server and model campaigns run on when the
admin panel names none.

## Long-story memory

The story so far is packed into the model's window with room to spare. When a
story outgrows it, the oldest passages leave the prompt and are folded into a
running summary (`src/lib/dm/compaction.ts`), so plot threads, debts and
secrets outlast the text that set them up. Passages leave several at a time,
which keeps the start of the prompt the same from turn to turn and lets the
server's prompt cache carry it.

Reading a very long prompt from cold is slow;
set `LOCAL_TEXT_CONTEXT` lower if you'd rather bound that. By default the app
asks Ollama for no more than 64K on every platform: Ollama reserves the cache
for the whole window when it loads the model, used or not, and gpt-oss-20b's
native 128K is about 3 GB of cache on top of the model, more than a 16 GB
card has to spare.
Set `LOCAL_TEXT_CONTEXT` higher if your machine has the headroom. A model
under 16B parameters is capped at 32K: Qwen3.5 9B's
native 262K window would ask Ollama for about 8 GB of cache, more than the
weights, on the cards such a model is chosen for.
