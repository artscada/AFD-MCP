import { z } from "zod";
import { assertSafePrompt } from "../text-guard.js";

export const waitFields = {
  wait_mode: z.enum(["none", "all", "first", "count", "deadline"]).default("none"),
  wait_for_count: z.number().int().positive().optional(),
  wait_deadline_sec: z.number().int().positive().optional(),
} as const;

export const runInputSchema = z.object({
  prompt: z.string().min(1),
  timeout_sec: z.number().int().positive().default(180),
  ...waitFields,
});

export function assertValidPrompt(prompt: string): void {
  assertSafePrompt(prompt);
}

export function textResult(payload: unknown): { content: Array<{ type: "text"; text: string }> } {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}
