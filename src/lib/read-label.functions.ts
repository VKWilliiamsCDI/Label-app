import Anthropic from "@anthropic-ai/sdk";
import { createServerFn } from "@tanstack/react-start";

/**
 * Reads a competitor label photo into the Competitor shape.
 *
 * Provider order (server-side only, keys never reach the browser):
 *   1. ANTHROPIC_API_KEY  — calls Claude directly. Preferred; no Lovable dependency.
 *   2. LOVABLE_API_KEY    — Lovable AI gateway, kept so a Lovable-hosted deploy keeps working.
 * If neither is set the photo option reports that it isn't configured; paste / type still work.
 */
const READ_LABEL_PROMPT = `You are reading a photograph of a liquid fertilizer / turf product label. Extract the guaranteed analysis and derived-from information. Reply with ONLY a JSON object, no prose:
{"name":string,"manufacturer":string,"wt":number|null,
 "N":number,"P":number,"K":number,"Ca":number,"Mg":number,"S":number,"Fe":number,"Mn":number,"Zn":number,"Cu":number,"B":number,"Si":number,"Mo":number,
 "humic":number,"fulvic":number,"molasses":number,"seaweed":number,"polyol":number,
 "srn":boolean,"thio":boolean,"acetate":boolean,"wet":boolean,
 "chelate":"glucoheptonate"|"EDTA"|"citrate"|"amino / organic acid"|"sulfate (non-chelated)"|"",
 "derived":string}
Rules: all nutrient values are TOTAL percent by weight as printed (P as P2O5, K as K2O); use 0 when absent; "wt" is pounds per gallon if printed else null; "srn" true if slow-release / triazone / methylene urea / controlled-release nitrogen is stated; "thio" true if thiosulfate appears in derived-from; "acetate" true if potassium acetate appears; "wet" true if it is a wetting agent, surfactant or penetrant; "polyol" is surfactant/active percent if stated; "chelate" is the chelating agent family in derived-from. If the photo is unreadable return {"error":"unreadable"}.`;

export type ParsedLabel = Record<string, string | number | boolean | null>;

export interface ReadLabelResult {
  ok: boolean;
  data?: ParsedLabel;
  error?: string;
  /** Which backend read the label — handy when debugging a deployment. */
  provider?: "anthropic" | "lovable";
}

interface ReadLabelInput {
  image: string; // base64, no data-url prefix
  mediaType: string;
}

type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

const UNREADABLE = "Couldn't read that label.";

function parseLabelJson(text: string): ReadLabelResult {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { ok: false, error: UNREADABLE };
  let parsed: ParsedLabel;
  try {
    parsed = JSON.parse(match[0]) as ParsedLabel;
  } catch {
    return { ok: false, error: UNREADABLE };
  }
  if (parsed["error"]) return { ok: false, error: UNREADABLE };
  return { ok: true, data: parsed };
}

async function readWithAnthropic(
  apiKey: string,
  image: string,
  mediaType: ImageMediaType,
): Promise<ReadLabelResult> {
  const client = new Anthropic({ apiKey });
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5",
      max_tokens: 2048,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
            { type: "text", text: READ_LABEL_PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal")
      return { ok: false, error: UNREADABLE, provider: "anthropic" };
    const text = response.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");
    return { ...parseLabelJson(text), provider: "anthropic" };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError)
      return {
        ok: false,
        error: "The label reader's API key was rejected — ask the site owner to check it.",
        provider: "anthropic",
      };
    if (error instanceof Anthropic.RateLimitError)
      return {
        ok: false,
        error: "Too many photos at once. Wait a moment and try again.",
        provider: "anthropic",
      };
    if (error instanceof Anthropic.APIConnectionError)
      return {
        ok: false,
        error: "Couldn't reach the label reader. Try again.",
        provider: "anthropic",
      };
    console.error("Anthropic label read failed:", error);
    return {
      ok: false,
      error: "The label reader is unavailable right now.",
      provider: "anthropic",
    };
  }
}

async function readWithLovable(
  apiKey: string,
  image: string,
  mediaType: string,
): Promise<ReadLabelResult> {
  let response: Response;
  try {
    response = await fetch("https://ai.gateway.lovable.dev/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Lovable-API-Key": apiKey },
      body: JSON.stringify({
        model: "openai/gpt-5.6-sol",
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: READ_LABEL_PROMPT },
              { type: "input_image", image_url: `data:${mediaType};base64,${image}` },
            ],
          },
        ],
      }),
    });
  } catch {
    return { ok: false, error: "Couldn't reach the label reader. Try again.", provider: "lovable" };
  }

  if (!response.ok) {
    if (response.status === 402)
      return {
        ok: false,
        error: "AI credits are used up — ask the site owner to top up.",
        provider: "lovable",
      };
    if (response.status === 403)
      return {
        ok: false,
        error: "Label reading is turned off for this workspace.",
        provider: "lovable",
      };
    if (response.status === 429)
      return {
        ok: false,
        error: "Too many photos at once. Wait a moment and try again.",
        provider: "lovable",
      };
    return { ok: false, error: "The label reader is unavailable right now.", provider: "lovable" };
  }

  const json = (await response.json()) as {
    output_text?: string;
    output?: Array<{ content?: Array<{ text?: string }> }>;
  };
  const text =
    json.output_text ??
    json.output
      ?.flatMap((item) => item.content ?? [])
      .map((part) => part.text ?? "")
      .join("") ??
    "";
  return { ...parseLabelJson(text), provider: "lovable" };
}

export const readLabel = createServerFn({ method: "POST" })
  .inputValidator((input: ReadLabelInput) => {
    if (!input || typeof input.image !== "string" || input.image.length < 32) {
      throw new Error("A label photo is required.");
    }
    const mediaType = typeof input.mediaType === "string" ? input.mediaType : "";
    return {
      image: input.image,
      mediaType: (/^image\/(jpeg|png|webp|gif)$/.test(mediaType)
        ? mediaType
        : "image/jpeg") as ImageMediaType,
    };
  })
  .handler(async ({ data }): Promise<ReadLabelResult> => {
    const anthropicKey = process.env["ANTHROPIC_API_KEY"];
    if (anthropicKey) return readWithAnthropic(anthropicKey, data.image, data.mediaType);
    const lovableKey = process.env["LOVABLE_API_KEY"];
    if (lovableKey) return readWithLovable(lovableKey, data.image, data.mediaType);
    return {
      ok: false,
      error: "Label reading isn't configured yet — set ANTHROPIC_API_KEY on the server.",
    };
  });
