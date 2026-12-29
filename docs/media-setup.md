# Setting up pictures, narration and dictation

All three are optional. The game plays in text without any of them, and each
one fails soft: a missing picture shows a placeholder, a passage that could not
be read aloud says why at the table. Set up only what you want.

Everything here is done once by the server's admin, in **Admin** (the account
menu, top right). Players never touch it.

| You want | Easiest route | Needs |
|---|---|---|
| Pictures (portraits, scene art, maps) | ComfyUI on the same machine | a GPU, a checkpoint file |
| Pictures with no GPU | an OpenAI key | an OpenAI account (paid per picture) |
| Narration read aloud | Kokoro-FastAPI in Docker | Docker; a GPU is optional |
| Narration with no local service | an OpenAI key | an OpenAI account (paid per passage) |
| Dictation and push-to-talk | the built-in engine | a 76 MB download, nothing else |

## Pictures with ComfyUI

1. **Install ComfyUI.** Follow the install for your system in the
   [ComfyUI README](https://github.com/comfyanonymous/ComfyUI#installing). The
   desktop installer and the portable Windows build both work; so does a
   manual install:

   ```bash
   git clone https://github.com/comfyanonymous/ComfyUI
   cd ComfyUI
   python -m venv venv && source venv/bin/activate
   pip install -r requirements.txt
   ```

   Install the PyTorch build for your GPU first if the ComfyUI README says to.

2. **Give it a model.** Either add the files of one of the image models the
   app knows (Z-Image Turbo, Qwen Image 2.1, FLUX.2 [klein] and more; **Admin >
   Image generation** lists each one's files, sizes and download links, and
   what your hardware was measured doing with it), or put one checkpoint file
   (`.safetensors`) in `ComfyUI/models/checkpoints/`. Any SDXL-class checkpoint
   suits the sizes the game asks for (1024 to 1344 on the long side). The
   campaign's genre supplies the art style either way.

3. **Start it.**

   ```bash
   python main.py --listen 127.0.0.1 --port 8188
   ```

   Open `http://127.0.0.1:8188` in a browser to confirm it is up. If Open
   Game Master runs in Docker, or on another machine, start ComfyUI with
   `--listen 0.0.0.0` so it can be reached from outside its own machine.

4. **Point the server at it.** In **Admin > Image generation**:
   - **Default backend**: ComfyUI (local)
   - **Server URL**: `http://127.0.0.1:8188` (in Docker:
     `http://host.docker.internal:8188`, which is the compose file's default)
   - **Image model**: pick a model or a checkpoint from the list. Nothing is
     painted until one is picked: the app names no checkpoint of its own and
     takes none from ComfyUI's list, and the panel says so while the field is
     empty

   Save. New characters get a portrait, scenes get art, and fights get a
   painted map. Campaigns made before a checkpoint was picked paint with the
   one picked here.

Things to know:

- Pictures and narration share one queue and run one at a time. On a machine
  where the GM model and the image model share memory, that is what keeps a
  picture from stalling a turn.
- ComfyUI must be running whenever you want pictures. Nothing breaks when it is
  not; the placeholder has a Generate button that works once it is back.
- The other backends (the FLUX worker, OpenAI), and every model's measured
  time and memory, are covered in [image-generation.md](image-generation.md).

## Pictures with an OpenAI key (no GPU)

In **Admin > Image generation** choose **OpenAI-compatible images API** as the default backend,
paste a key, and pick the **Model** from the picture models the server lists
(or set `OPENAI_IMAGE_MODEL`). Nothing is painted until a model is picked. If
the story's text model already runs on OpenAI, the same key covers pictures
and you can leave the key field empty. Each picture is billed to that key.

## Narration (text to speech)

### Built-in Kokoro for English narration

On a desktop or server host, open **Admin > Speech**, choose **Built-in
Kokoro (English)** under **Narration server** and select **Download Kokoro**.
Only that button starts the download. The host fetches about 109 MB: the
model, tokenizer and 28 voice files from
[Hugging Face](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX),
and the phonemizer and MP3 encoder from npm, and checks each pinned file. If interrupted,
retry to reuse completed files. Use **Test narration** to hear a line, then
save settings. Choosing a different provider leaves the files installed.

The host runs the model on its CPU and sends players the finished audio.
After installation, narration works offline. The first line loads the
model. A busy host may take longer, since lines run one at a time. The
host releases the model after five idle minutes. Files live in
`models/speech/kokoro` on the existing speech volume. A server managed by
environment variables can select `TTS_PROVIDER=builtin` after installation.

Try `af_nicole`, `bm_fable` or a blend such as `af_nicole(60)+am_onyx(40)`.
An unavailable campaign voice uses the host's default, which starts as
Heart. For other languages, GPU acceleration or a world hosted on Android,
use an external speech service. Android players can join a table with
built-in narration on another host.

### Kokoro-FastAPI, the default

1. **Start the service.** With Docker:

   ```bash
   # CPU
   docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
   # NVIDIA GPU, up to the RTX 40 series
   docker run -d --name kokoro --gpus all -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-gpu:latest
   # NVIDIA RTX 50 series (Blackwell)
   docker run -d --name kokoro --gpus all -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-gpu:latest-cu128
   ```

   The plain `:latest` GPU image is built on CUDA 12.6, which has no kernels
   for RTX 50 series cards: Kokoro starts, then fails on the card. Those
   cards need the `cu128` image. On Windows, `--gpus all` needs Docker
   Desktop's WSL 2 backend and a current NVIDIA driver.

   Other ways to run it are in the
   [Kokoro-FastAPI README](https://github.com/remsky/Kokoro-FastAPI). The first
   start downloads the voice model.

2. **Point the server at it.** In **Admin > Speech**, under **Narration (text
   to speech)**:
   - **Narration server**: Kokoro-FastAPI (local)
   - **Kokoro server URL**: `http://127.0.0.1:8880` (in Docker:
     `http://host.docker.internal:8880`, the compose file's default)

   Press **Test narration**. It speaks one line through the settings as
   typed, saved or not, and tells you what went wrong if it could not.

3. **Pick a voice.** Each campaign chooses its narrator in its own settings,
   from the voices the service lists. Players mute, replay and set the volume
   for themselves.

#### Picking and mixing Kokoro voices

Open **Table settings → Narration and character voices** and turn on
narration. For English campaigns the voice menu suggests voices for the
genre, including a blend when both voices are available. A recommendation
never replaces the narrator you picked.

Choose **Mix voices…** in the voice menu, pick two voices in the same
language and move the slider toward the voice you want to hear more of.
Preview the sound, then choose **Use mix**. The narrator and each character
keep their own pace. **Cancel** leaves the assigned voice alone.

To use a mix again, give it a name and choose **Save favourite**. Open the
mixer in **Character voices** or the workshop's NPC editor to load it.
Favourites live on this device for this server. The table stores the
actual voice formula, so removing a favourite leaves assigned voices intact.
The **Custom voice…** field still accepts formulas typed by hand.

### Any OpenAI-compatible speech server

Anything that answers OpenAI's `/v1/audio/speech` works: OpenAI itself, or a
local server such as Speaches or openedai-speech. In **Admin > Speech**:

- **Narration server**: OpenAI-compatible server
- **Server base URL**: the server's `/v1` address
  (`https://api.openai.com/v1` for OpenAI)
- **Model**: picked from the models the server lists (or `TTS_MODEL`).
  Nothing is read aloud until one is picked, except that a server of your
  own that lists exactly one model runs it when the field is blank. OpenAI
  itself always needs one picked
- **API key**: the server's key. On OpenAI itself, empty falls back to the key
  saved for pictures
- **Default voice**: used when a campaign names a voice this server lacks

Press **Test narration** before you save. Campaigns pick from the voices the server
lists, or type a custom one.

#### Phonon: no GPU, fifteen languages

[Phonon](https://github.com/gradium-ai/xn-ptts) is a small speech engine that
runs on the CPU and comes with an OpenAI-compatible server. It speaks languages
Kokoro does not, German, Dutch, Polish, Swedish and Korean among them.

1. **Start the service.** In English:

   ```bash
   docker run -d --name phonon -p 8880:8880 \
     -e PTTS_LANG=en -e PTTS_QUANT=q8 -e PTTS_IGNORE_SPEED=true \
     ghcr.io/gradium-ai/ptts-openai-server:latest
   ```

   One container speaks one language. For another, name the language and its
   model, here Spanish:

   ```bash
   docker run -d --name phonon -p 8880:8880 \
     -e PTTS_LANG=es -e PTTS_MODEL=hf://gradium/phonon-40m-es -e HF_TOKEN=<your token> \
     -e PTTS_QUANT=q8 -e PTTS_IGNORE_SPEED=true \
     ghcr.io/gradium-ai/ptts-openai-server:latest
   ```

   These models are for non-commercial use (CC BY-NC 4.0). Hugging Face hands
   one out once you have accepted its terms on
   [its page](https://huggingface.co/gradium/phonon-40m-es), which is what the
   token is for. The English one above is Apache 2.0 and needs no token.

   The first start downloads the model and its voices, and the server answers
   once they are loaded. Kokoro-FastAPI uses port 8880 too: with both on one
   machine, give this one another, such as `-p 8881:8880`.

2. **Point the server at it**, as above: **OpenAI-compatible server**, the
   base URL `http://127.0.0.1:8880/v1` (in Docker:
   `http://host.docker.internal:8880/v1`), and no key. **Model** can stay
   blank, since the server lists only one. Pick a **Default voice**, because
   a campaign that still names a Kokoro voice is read in that one.

Two things differ from Kokoro. The voices have one pace: `PTTS_IGNORE_SPEED`
keeps a narrator or a character with another pace from being refused, and is
read at the normal one. And whispers, shouts and moods are read in the ordinary
voice, since the server ignores the request's `instructions`. For voices of your
own, see the
[server's guide](https://github.com/gradium-ai/xn-ptts/blob/main/ptts-openai-server/README.md).

### Whispers, shouts and other deliveries

A line is said the way the story says it is. "Behind you," she whispers, is
whispered, and a shout is shouted. There is nothing to switch on and nothing to
type into the story: the server works it out from the words around the line and
keeps it beside the line, so no stage direction ever shows in the transcript, the
chronicle or an export.

What you hear depends on the voice engine:

- **Kokoro, built in or its own server**, cannot act. The host makes its whispers
  and shouts from its ordinary voice: a whisper has the voice taken out of it, a
  shout is raised in pitch as well as loudness. They are an effect, not a
  performance, and other moods are read in the ordinary voice. This uses the
  260 KB MP3 encoder that comes with built-in Kokoro, fetched once on first use. A
  host that cannot fetch it reads the line in the ordinary voice.
- **An OpenAI-compatible server** is told how to say the line in the request's
  `instructions` field: whispered, soft, shouted, laughing, in tears, angry or
  afraid. How well it does so is up to the engine. A server that refuses the field
  is asked again without it.
- **Realtime** is told the same in its reading instructions.

Whispers and shouts are found in every table language, in a human GM's narration
as much as the AI's. The other moods need the AI that reads the narration.

### When the voice starts

The table hears a passage as it is made, starting from the first sound the speech
server sends. A server that answers in pieces, as Kokoro-FastAPI does, starts
sooner than one that sends a clip only when it is finished. This is always on.

### Migrating OpenAI narration to Realtime

OpenAI [retires its Speech API models on January 6, 2027](https://developers.openai.com/api/docs/guides/text-to-speech).
OGM leaves your selection alone. If you use OpenAI directly, go to **Admin > Speech**,
keep **OpenAI-compatible server** and the standard OpenAI address, and choose
`gpt-realtime-2.1-mini` from **Model**. Use the same OpenAI key with access to
the model. Choose a voice such as `marin` or `cedar`, press **Test narration**,
and save. Check the narrator and NPCs in a short scene before your next session.
Realtime lacks `fable`, `nova` and `onyx`. Unsupported voices use the server
default, or `alloy` if that default is also unsupported.

The OGM server needs outbound secure WebSocket access to OpenAI. Realtime
sends raw audio, which the host encodes to MP3 with the encoder built-in Kokoro
uses. If Kokoro was never downloaded, the host fetches that one 260 KB file
from npm before the first clip and checks its pinned digest. Each new clip
sends just its script and reading instructions. There is no microphone input
or shared conversation. Realtime is conversational and can change words despite
the instruction to read verbatim. Listen for changes to names, numbers and dialogue.
Finished clips play and replay like other narration. A failed clip is not retried
automatically, since a provider can bill for partial output. Kokoro and custom
speech servers continue to use HTTP.

**Budget for generated speech.** At the [published rates](https://developers.openai.com/api/docs/pricing)
in December 2026, the mini replacement costs $20 per million audio output tokens.
At [20 tokens per second](https://developers.openai.com/api/docs/guides/voice-latency-cost?voice-api=realtime),
that is about US$1.44 per hour of audio, plus text tokens. Tests and new previews
also generate audio. Replaying an existing file does not. The usage page counts
narrated characters and cannot predict a token bill.

### No narration

Set **Narration server** to **Off: no narration on this server**. The speaker buttons leave the table.

## Dictation and push-to-talk (speech to text)

**The built-in engine is the easy route.** In **Admin > Speech**, under
**Dictation (speech to text)**, press the install button on **Built-in speech
recognition**. It downloads Whisper once (76 MB) and runs it inside the server
on the CPU. No separate service, and nothing leaves the machine.

A separate Whisper service is only worth it for a bigger model or a GPU. Any
server that answers `/v1/audio/transcriptions` works (faster-whisper-server,
Speaches). Enter its address as **Whisper STT URL** and pick its **Whisper
model** from the models it lists (blank uses its only model when it lists
one); when it answers, it is used ahead of the built-in engine. With no model
it is skipped.

With neither, a saved OpenAI key is used once a **Transcription model** is
picked for it (under **OpenAI transcription**, or `STT_OPENAI_MODEL`); the
Speech section says so while a key waits for one. After that only the Android
app can still listen, with the phone's own speech recognition; a browser or
the desktop app has none, so there the mic buttons are hidden.

## In Docker

Inside a container `127.0.0.1` is the container itself, so the compose file
points every service at `host.docker.internal` instead. Two things follow:

- Start ComfyUI, Kokoro and any Whisper service so they listen beyond
  loopback (`--listen 0.0.0.0` for ComfyUI; the Docker commands above already
  publish Kokoro's port).
- If you type an address into Admin, use `host.docker.internal`, not
  `127.0.0.1`.

## When it does not work

- **No pictures, only placeholders.** Open the ComfyUI address in a browser
  from the machine the server runs on. If it does not load there, the server
  cannot reach it either. Then check that the checkpoint list in **Admin >
  Image generation** is not empty, and that an **Image model** is picked.
- **A passage is not read aloud.** The table shows the reason on the message
  and above the composer. **Test narration** in **Admin > Speech** repeats the same call
  on demand.
- **The mic buttons are missing** (dictation and the composer's push-to-talk).
  No engine is available: install the built-in one.

Every setting here also has an environment variable, listed in
[configuration.md](configuration.md). A value saved in Admin wins over the
environment.
