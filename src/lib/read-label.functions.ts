import { createServerFn } from "@tanstack/react-start";

/** Prompt used to read a competitor label photo. Returned JSON maps 1:1 onto Competitor. */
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
}

interface ReadLabelInput {
  image: string; // base64, no data-url prefix
  mediaType: string;
}

export const readLabel = createServerFn({ method: "POST" })
  .inputValidator((input: ReadLabelInput) => {
    if (!input || typeof input.image !== "string" || input.image.length < 32) {
      throw new Error("A label photo is required.");
    }
    const mediaType = typeof input.mediaType === "string" ? input.mediaType : "";
    return {
      image: input.image,
      mediaType: /^image\/(jpeg|png|webp|heic|heif|gif)$/.test(mediaType)
        ? mediaType
        : "image/jpeg",
    };
  })
  .handler(async ({ data }): Promise<ReadLabelResult> => {
    const apiKey = process.env["LOVABLE_API_KEY"];
    if (!apiKey) return { ok: false, error: "Label reading isn't configured yet." };

    let response: Response;
    try {
      response = await fetch("https://ai.gateway.lovable.dev/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Lovable-API-Key": apiKey,
        },
        body: JSON.stringify({
          model: "openai/gpt-5.6-sol",
          input: [
            {
              role: "user",
              content: [
                { type: "input_text", text: READ_LABEL_PROMPT },
                {
                  type: "input_image",
                  image_url: `data:${data.mediaType};base64,${data.image}`,
                },
              ],
            },
          ],
        }),
      });
    } catch {
      return { ok: false, error: "Couldn't reach the label reader. Try again." };
    }

    if (!response.ok) {
      if (response.status === 402)
        return { ok: false, error: "AI credits are used up — ask the site owner to top up." };
      if (response.status === 403)
        return { ok: false, error: "Label reading is turned off for this workspace." };
      if (response.status === 429)
        return { ok: false, error: "Too many photos at once. Wait a moment and try again." };
      return { ok: false, error: "The label reader is unavailable right now." };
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

    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, error: "Couldn't read that label." };

    let parsed: ParsedLabel;
    try {
      parsed = JSON.parse(match[0]) as ParsedLabel;
    } catch {
      return { ok: false, error: "Couldn't read that label." };
    }
    if (parsed["error"]) return { ok: false, error: "Couldn't read that label." };
    return { ok: true, data: parsed };
  });
