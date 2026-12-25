import { describe, expect, it } from "vitest";
import { createTelnyx } from "../../providers/telnyx/index.js";
import { streamSpeech } from "../../stream-speech.js";
import { collectStreamAndSave, generateSpeech } from "./_save-audio.js";

const hasKey = !!process.env.TELNYX_API_KEY;

describe.skipIf(!hasKey)("Telnyx e2e", () => {
  const TEST_TEXT = "Hello from the speech SDK.";
  const voice =
    process.env.TELNYX_VOICE_ID ?? "00967b2f-88a6-4a31-8153-110a92134b9f";

  it("generates mp3 by default", async () => {
    const result = await generateSpeech({
      model: createTelnyx()(),
      text: TEST_TEXT,
      voice,
    });

    expect(result.audio.uint8Array.length).toBeGreaterThan(1000);
    expect(result.audio.mediaType).toBe("audio/mpeg");
  });

  it("streams audio via streamSpeech", async () => {
    const result = await streamSpeech({
      model: createTelnyx()(),
      text: TEST_TEXT,
      voice,
    });

    expect(result.mediaType).toBe("audio/mpeg");
    const bytes = await collectStreamAndSave(result);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it("supports wav output", async () => {
    const result = await generateSpeech({
      model: createTelnyx()(),
      text: TEST_TEXT,
      voice,
      output: { format: "wav", sampleRate: 24_000 },
    });

    expect(result.audio.mediaType).toBe("audio/wav");
    expect(result.audio.uint8Array.length).toBeGreaterThan(1000);
  });
});
