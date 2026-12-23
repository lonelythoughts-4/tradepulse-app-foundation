const paperEventLabels: Record<string, string> = {
  TARGET_LOCKED: "Target locked",
  TARGET_UNLOCKED: "Target unlocked",
  TARGET_UNLOCKED_LIQUIDATED: "Target unlocked",
};

export function paperEventLabel(value: unknown, fallback = "Update"): string {
  const code = String(value || "").trim().toUpperCase();
  if (!code) return fallback;
  if (paperEventLabels[code]) return paperEventLabels[code];
  if (code.startsWith("TARGET_")) return "Target updated";
  return code.toLowerCase().replace(/(^|_)([a-z])/g, (_match, separator: string, letter: string) =>
    `${separator ? " " : ""}${letter.toUpperCase()}`);
}
