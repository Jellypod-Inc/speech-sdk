# Telnyx

| | |
| --- | --- |
| Prefix | `telnyx` |
| Default model | `Ultra` |
| Env var | `TELNYX_API_KEY` |
| Official docs | https://developers.telnyx.com/docs/voice/tts/providers/telnyx |

## Models

| Model   | Streaming | Audio Tags | Voice Cloning | Notes                                                    |
| ------- | --------- | ---------- | ------------- | -------------------------------------------------------- |
| `Ultra` | Yes       | No         | No            | 8, 16, 22.05, 24, 44.1 or 48 kHz for `wav` and `pcm` |

## Usage

```ts
await generateSpeech({
  model: "telnyx/Ultra",
  text: "Hello!",
  voice: "00967b2f-88a6-4a31-8153-110a92134b9f",
})
```

A voice is required. Telnyx voice ids have the form `Telnyx.<model>.<voice>`. Pass the last part, or the full id for the same model as returned by `GET https://api.telnyx.com/v2/text-to-speech/voices`.

The model is the middle part of the id, so other Telnyx voice models (for example `telnyx/KokoroTTS` with voice `af_heart`) also synthesize. Only `Ultra` has `output` conversion and conversation stitching set up. Long text is not split automatically: pass `maxInputChars` to chunk it. The stitched audio is WAV unless you pass `output`.

Audio is MP3 unless you pass `output`. Telnyx has no MP3 bitrate setting, so with `output.bitrate` the SDK requests PCM and encodes the MP3 itself.

## Provider Options

Sent in the request's `telnyx` object:

```ts
await generateSpeech({
  model: "telnyx/Ultra",
  text: "Hello!",
  voice: "00967b2f-88a6-4a31-8153-110a92134b9f",
  providerOptions: {
    voice_speed: 1.2,
    emotion: "happy",
  },
})
```

## Factory

```ts
import { createTelnyx } from "@speech-sdk/core/providers"
const telnyx = createTelnyx({ apiKey: process.env.TELNYX_API_KEY })
await generateSpeech({ model: telnyx("Ultra"), text: "...", voice: "00967b2f-88a6-4a31-8153-110a92134b9f" })
```
