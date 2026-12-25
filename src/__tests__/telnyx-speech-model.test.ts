import { describe, expect, it, vi } from "vitest";
import { UnsupportedSampleRateError } from "../errors.js";
import {
  createTelnyx,
  TelnyxSpeechProvider,
} from "../providers/telnyx/index.js";
import { resolveModel } from "../resolve-provider.js";

const VOICE = "00967b2f-88a6-4a31-8153-110a92134b9f";
const URL = "https://api.telnyx.com/v2/text-to-speech/speech";

function audioFetch(contentType: string) {
  return vi.fn().mockResolvedValue(
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": contentType },
    })
  );
}

function sentBody(mockFetch: ReturnType<typeof audioFetch>) {
  return JSON.parse(mockFetch.mock.calls[0][1].body);
}

describe("TelnyxSpeechProvider", () => {
  it("posts the full voice id and asks for mp3 by default", async () => {
    const mockFetch = audioFetch("audio/mpeg");
    const provider = new TelnyxSpeechProvider({
      apiKey: "test-key",
      fetch: mockFetch,
    });

    const result = await provider.generate({
      modelId: "Ultra",
      text: "Hello",
      voice: VOICE,
    });

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(URL);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(sentBody(mockFetch)).toEqual({
      voice: `Telnyx.Ultra.${VOICE}`,
      text: "Hello",
      telnyx: { response_format: "mp3" },
    });
    expect(result.mediaType).toBe("audio/mpeg");
    expect(result.audio).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("does not repeat the prefix of a full voice id", async () => {
    const mockFetch = audioFetch("audio/mpeg");
    const provider = new TelnyxSpeechProvider({
      apiKey: "k",
      fetch: mockFetch,
    });

    await provider.generate({
      modelId: "Ultra",
      text: "Hello",
      voice: `Telnyx.Ultra.${VOICE}`,
    });

    expect(sentBody(mockFetch).voice).toBe(`Telnyx.Ultra.${VOICE}`);
  });

  it("sends providerOptions in the telnyx object", async () => {
    const mockFetch = audioFetch("audio/mpeg");
    const provider = new TelnyxSpeechProvider({
      apiKey: "k",
      fetch: mockFetch,
    });

    await provider.generate({
      modelId: "Ultra",
      text: "Hello",
      voice: VOICE,
      providerOptions: { voice_speed: 1.2 },
    });

    expect(sentBody(mockFetch).telnyx).toEqual({
      response_format: "mp3",
      voice_speed: 1.2,
    });
  });

  it("pins the sample rate of PCM and reports it", async () => {
    const mockFetch = audioFetch("audio/pcm");
    const provider = new TelnyxSpeechProvider({
      apiKey: "k",
      fetch: mockFetch,
    });

    const result = await provider.generate({
      modelId: "Ultra",
      text: "Hello",
      voice: VOICE,
      providerOptions: { response_format: "pcm" },
    });

    expect(sentBody(mockFetch).telnyx.sampling_rate).toBe(24_000);
    expect(result.mediaType).toBe("audio/pcm;rate=24000");
  });

  it("streams the response body", async () => {
    const mockFetch = audioFetch("audio/mpeg");
    const provider = new TelnyxSpeechProvider({
      apiKey: "k",
      fetch: mockFetch,
    });

    const result = await provider.stream({
      modelId: "Ultra",
      text: "Hello",
      voice: VOICE,
    });

    const bytes = await new Response(result.stream).arrayBuffer();
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect(result.mediaType).toBe("audio/mpeg");
  });

  it("requires a voice", async () => {
    const mockFetch = audioFetch("audio/mpeg");
    const provider = new TelnyxSpeechProvider({
      apiKey: "k",
      fetch: mockFetch,
    });

    await expect(
      provider.generate({ modelId: "Ultra", text: "Hello" })
    ).rejects.toThrow("voice is required");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("surfaces API errors with the status", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          errors: [{ code: "10009", title: "Authentication failed" }],
        }),
        { status: 401 }
      )
    );
    const provider = new TelnyxSpeechProvider({
      apiKey: "bad",
      fetch: mockFetch,
    });

    await expect(
      provider.generate({ modelId: "Ultra", text: "Hello", voice: VOICE })
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("asks for PCM when the output is wav or pcm", () => {
    const provider = new TelnyxSpeechProvider({});
    for (const format of ["wav", "pcm"] as const) {
      expect(
        provider.resolveOutputFormat("Ultra", { format, sampleRate: 16_000 })
      ).toEqual({
        providerOptions: { response_format: "pcm", sampling_rate: 16_000 },
        expectedMediaType: "audio/pcm;rate=16000",
      });
    }
  });

  it("only sends a rate for mp3 when the caller asks for one", () => {
    const provider = new TelnyxSpeechProvider({});
    expect(
      provider.resolveOutputFormat("Ultra", { format: "mp3" })?.providerOptions
    ).toEqual({ response_format: "mp3" });
    expect(
      provider.resolveOutputFormat("Ultra", {
        format: "mp3",
        sampleRate: 44_100,
      })?.providerOptions
    ).toEqual({ response_format: "mp3", sampling_rate: 44_100 });
  });

  it("asks for PCM when an mp3 bitrate is set, so the SDK can encode it", () => {
    const provider = new TelnyxSpeechProvider({});
    expect(
      provider.resolveOutputFormat("Ultra", {
        format: "mp3",
        bitrate: 64,
        sampleRate: 24_000,
      })
    ).toEqual({
      providerOptions: { response_format: "pcm", sampling_rate: 24_000 },
      expectedMediaType: "audio/pcm;rate=24000",
    });
  });

  it("stitches at the highest rate by default", () => {
    const provider = new TelnyxSpeechProvider({});
    expect(provider.getStitchOptions("Ultra")).toEqual({
      providerOptions: { response_format: "pcm", sampling_rate: 48_000 },
      mediaType: "audio/pcm;rate=48000",
    });
  });

  it("rejects an unsupported sample rate", () => {
    const provider = new TelnyxSpeechProvider({});
    expect(() =>
      provider.getStitchOptions("Ultra", { sampleRate: 32_000 })
    ).toThrow(UnsupportedSampleRateError);
  });

  it("resolves from the model string and the factory", () => {
    expect(resolveModel("telnyx").modelId).toBe("Ultra");
    expect(resolveModel("telnyx/KokoroTTS").modelId).toBe("KokoroTTS");
    expect(createTelnyx()().provider.id).toBe("telnyx");
  });
});
