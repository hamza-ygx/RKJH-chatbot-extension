export const FILL_DENYLIST: readonly string[] = [
  "Signera",
  "Skicka",
  "Skicka in",
  "Godkänn",
  "Bekräfta",
  "Lås",
  "Arkivera",
  "Ta bort",
  "Radera",
  "Lämna in",
  "Spara och stäng",
  "Submit",
  "Sign",
  "Confirm",
  "Approve",
  "Delete",
  "Lock",
  "Archive",
];

export const ALLOWED_INPUT_TYPES: readonly string[] = ["text", "search", "number"];

export const FORBIDDEN_INPUT_TYPES: readonly string[] = [
  "password",
  "file",
  "checkbox",
  "radio",
  "submit",
  "button",
  "hidden",
  "reset",
  "image",
];

export const NUMBER_FREE_TEXT_HINTS: readonly string[] = ["belopp", "amount", "summa", "kr", "sek"];

export const AUTOSAVE_DETECTED = true;

export const SENSEWORKS_HOST_PATTERNS: readonly RegExp[] = [
  /^https:\/\/([a-z0-9-]+\.)*senseworks\.app(\/|$)/,
  /^https:\/\/([a-z0-9-]+\.)*senseworks\.io(\/|$)/,
];

export const SENSEWORKS_HOME = "https://www.senseworks.io/sv/home";

export function isSenseworksUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return SENSEWORKS_HOST_PATTERNS.some((re) => re.test(url));
}

export function isWebUrl(url: string | undefined | null): boolean {
  return !!url && /^https?:\/\//i.test(url);
}

export function isAllowedUrl(url: string | undefined | null): boolean {
  return isWebUrl(url);
}

export function isSafeNavigationUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function normaliseButtonText(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function matchesDenylist(text: string, denylist: readonly string[] = FILL_DENYLIST): boolean {
  const t = normaliseButtonText(text);
  if (!t) return false;
  return denylist.some((d) => {
    const n = normaliseButtonText(d);
    return t === n || t.startsWith(n + " ") || t.endsWith(" " + n);
  });
}

export const FILL_DECISION_TIMEOUT_MS = 10 * 60 * 1000;
export const MAX_MODEL_TURNS_PER_MESSAGE = 12;
export const MAX_SERVER_TOOL_ROUNDS = 5;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_SCREENSHOT_LONG_SIDE = 1568;
export const MAX_IMAGES_PER_CONVERSATION = 40;
