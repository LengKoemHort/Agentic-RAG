const KHMER_REGEX = /[\u1780-\u17FF\u19E0-\u19FF]/;

export function containsKhmerScript(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }

  return KHMER_REGEX.test(value);
}

export function getContentLanguage(
  value: string | null | undefined,
  fallback: "en" | "km" = "en",
): "en" | "km" {
  return containsKhmerScript(value) ? "km" : fallback;
}

export function getKhmerFontClass(value: string | null | undefined): string {
  return containsKhmerScript(value) ? "font-khmer" : "";
}
