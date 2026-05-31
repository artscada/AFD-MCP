export function assertSafePrompt(prompt: string): void {
  if (!prompt.trim()) {
    throw new Error("Prompt must not be empty.");
  }

  if (prompt.includes("\u0000")) {
    throw new Error("Prompt contains NUL characters.");
  }

  const controlChars = prompt.match(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g) ?? [];
  if (controlChars.length > 0) {
    throw new Error("Prompt contains unsupported control characters.");
  }

  const replacementChars = prompt.match(/\uFFFD/g) ?? [];
  if (replacementChars.length > 0) {
    throw new Error("Prompt appears to contain broken encoding replacement characters.");
  }
}
