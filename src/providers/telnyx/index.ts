import type { AudioOutput } from "../../audio-output.js";
import { SpeechSDKError } from "../../errors.js";
import {
  handleErrorResponse,
  resolveApiKey,
  SDK_USER_AGENT,
} from "../../provider-utils.js";
import {
  type ModelInfo,
  type ResolvedModel,
  resolveSampleRate,
  type SpeechProvider,
} from "../../speech-provider.js";
import type { ResolvedSTTModel } from "../../speech-to-text-provider.js";

const TELNYX_DEFAULT_BASE_URL = "https://api.telnyx.com/v2";
const TELNYX_ULTRA_RATES = [
  8000, 16_000, 22_050, 24_000, 44_100, 48_000,
] as const;
const TELNYX_DEFAULT_PCM_RATE = 24_000;

export interface TelnyxSpeechProviderConfig {
  apiKey?: string;
  baseURL?: string;
  fallbackSTT?: ResolvedSTTModel;
  fetch?: typeof globalThis.fetch;
}

export const TELNYX_PROVIDER_ID = "telnyx" as const;

export const TELNYX_MODELS: readonly ModelInfo[] = [
  {
    id: "Ultra",
    releaseDate: "",
    languages: [
      "ar",
      "bg",
      "bn",
      "ca",
      "cs",
      "da",
      "de",
      "el",
      "en",
      "es",
      "eu",
      "fi",
      "fr",
      "gl",
      "gu",
      "he",
      "hi",
      "hr",
      "hu",
      "id",
      "it",
      "ja",
      "ka",
      "kn",
      "ko",
      "ml",
      "mr",
      "ms",
      "nl",
      "no",
      "or",
      "pa",
      "pl",
      "pt",
      "ro",
      "ru",
      "sk",
      "sv",
      "ta",
      "te",
      "th",
      "tl",
      "tr",
      "uk",
      "ur",
      "vi",
      "yue",
      "zh",
    ],
    features: ["streaming"],
  },
] as const;

interface TelnyxRequestOptions {
  abortSignal?: AbortSignal;
  headers?: Record<string, string>;
  modelId: string;
  providerOptions?: Record<string, unknown>;
  text: string;
  voice?: string;
}

export class TelnyxSpeechProvider implements SpeechProvider<string, string> {
  readonly id = TELNYX_PROVIDER_ID;
  readonly defaultModel = "Ultra";

  readonly models = TELNYX_MODELS;

  private readonly apiKey: string | undefined;
  private readonly baseURL: string;
  private readonly fetchFn: typeof globalThis.fetch;

  constructor(config: TelnyxSpeechProviderConfig) {
    this.apiKey = config.apiKey;
    this.baseURL = config.baseURL ?? TELNYX_DEFAULT_BASE_URL;
    this.fetchFn = config.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async generate(options: TelnyxRequestOptions): Promise<{
    audio: Uint8Array;
    mediaType: string;
  }> {
    const { response, mediaType } = await this.synthesize(options);
    return {
      audio: new Uint8Array(await response.arrayBuffer()),
      mediaType,
    };
  }

  async stream(options: TelnyxRequestOptions): Promise<{
    stream: ReadableStream<Uint8Array>;
    mediaType: string;
  }> {
    const { response, mediaType } = await this.synthesize(options);
    if (!response.body) {
      throw new Error(`telnyx/${options.modelId}: response has no body`);
    }
    return { stream: response.body, mediaType };
  }

  private async synthesize(
    options: TelnyxRequestOptions
  ): Promise<{ response: Response; mediaType: string }> {
    if (!options.voice) {
      throw new SpeechSDKError(`telnyx/${options.modelId}: voice is required`);
    }
    // Voice ids are `Telnyx.<model>.<voice>`; the voices endpoint returns them in that full form.
    const prefix = `Telnyx.${options.modelId}.`;
    const voice = options.voice.startsWith(prefix)
      ? options.voice
      : `${prefix}${options.voice}`;

    // The default container differs between Telnyx voice models, so always ask for one.
    const params: Record<string, unknown> = {
      response_format: "mp3",
      ...options.providerOptions,
    };
    // PCM comes back headerless with no rate in the Content-Type, so pin the rate we report.
    if (params.response_format === "pcm") {
      params.sampling_rate ??= TELNYX_DEFAULT_PCM_RATE;
    }

    const response = await this.fetchFn(
      `${this.baseURL}/text-to-speech/speech`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resolveApiKey(this.apiKey, "TELNYX_API_KEY", "Telnyx")}`,
          "X-User-Agent": SDK_USER_AGENT,
          ...options.headers,
        },
        body: JSON.stringify({ voice, text: options.text, telnyx: params }),
        signal: options.abortSignal,
      }
    );

    await handleErrorResponse(response, {
      provider: this.id,
      model: options.modelId,
      stage: "synthesis",
    });

    const contentType = response.headers.get("content-type") ?? "audio/mpeg";
    const mediaType = contentType.startsWith("audio/pcm")
      ? `audio/pcm;rate=${params.sampling_rate}`
      : contentType;

    return { response, mediaType };
  }

  supportedSampleRates(modelId: string): readonly number[] {
    return this.models.some((m) => m.id === modelId) ? TELNYX_ULTRA_RATES : [];
  }

  getStitchOptions(modelId: string, opts?: { sampleRate?: number }) {
    if (!this.models.some((m) => m.id === modelId)) {
      return;
    }
    const rate = resolveSampleRate(
      `telnyx/${modelId}`,
      this.supportedSampleRates(modelId),
      opts?.sampleRate
    );
    return {
      providerOptions: { response_format: "pcm", sampling_rate: rate },
      mediaType: `audio/pcm;rate=${rate}`,
    };
  }

  resolveOutputFormat(modelId: string, output: AudioOutput) {
    if (!this.models.some((m) => m.id === modelId)) {
      return;
    }
    const rate = resolveSampleRate(
      `telnyx/${modelId}`,
      this.supportedSampleRates(modelId),
      output.sampleRate
    );
    const pcm = {
      providerOptions: { response_format: "pcm", sampling_rate: rate },
      expectedMediaType: `audio/pcm;rate=${rate}`,
    };
    switch (output.format) {
      // Ultra rejects response_format=wav, so the SDK wraps the PCM itself.
      case "wav":
      case "pcm":
        return pcm;
      case "mp3":
        // The request has no bitrate field, so the SDK encodes a requested bitrate from PCM.
        if (output.bitrate != null) {
          return pcm;
        }
        return {
          providerOptions: {
            response_format: "mp3",
            ...(output.sampleRate != null && { sampling_rate: rate }),
          },
          expectedMediaType: "audio/mpeg",
        };
      default:
        return;
    }
  }
}

export function createTelnyx(config: TelnyxSpeechProviderConfig = {}) {
  const provider = new TelnyxSpeechProvider(config);
  const fallbackSTT = config.fallbackSTT;

  return function telnyx(modelId?: string): ResolvedModel<string> {
    return {
      provider,
      modelId: modelId ?? provider.defaultModel,
      ...(fallbackSTT && { fallbackSTT }),
    };
  };
}
