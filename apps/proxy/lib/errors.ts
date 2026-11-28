export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public messageSv: string,
  ) {
    super(code);
  }
}

export const Errors = {
  unauthorized: () => new HttpError(401, "unauthorized", "Du är inte inloggad. Logga in igen."),
  inactive: () => new HttpError(403, "inactive", "Ditt konto är inaktiverat. Kontakta administratören."),
  forbidden: () => new HttpError(403, "forbidden", "Du saknar behörighet för detta."),
  origin: () => new HttpError(403, "origin_not_allowed", "Anropet kommer från en otillåten källa."),
  badRequest: (detail = "Ogiltig förfrågan.") => new HttpError(400, "bad_request", detail),
  tooLarge: () =>
    new HttpError(413, "payload_too_large", "Förfrågan är för stor. Försök med en mindre skärmdump eller fil."),
  notFound: () => new HttpError(404, "not_found", "Hittades inte."),
  rateLimited: () =>
    new HttpError(429, "rate_limited", "För många förfrågningar. Vänta en minut och försök igen."),
  capReached: () =>
    new HttpError(429, "cap_reached", "Dagens tokenkvot är förbrukad. Den återställs vid midnatt (UTC)."),
  busy: () =>
    new HttpError(409, "conversation_busy", "Konversationen bearbetas redan. Vänta tills svaret är klart."),
  turnCap: () => new HttpError(409, "turn_cap", "Avbröt — för många steg."),
  methodNotAllowed: () => new HttpError(405, "method_not_allowed", "Metoden stöds inte."),
  upstream: () =>
    new HttpError(502, "upstream_error", "AI-tjänsten svarade inte som väntat. Försök igen om en stund."),
  overloaded: () =>
    new HttpError(503, "overloaded", "AI-tjänsten är överbelastad just nu. Försök igen om en stund."),
  internal: () => new HttpError(500, "internal", "Ett internt fel uppstod. Försök igen."),
  imageCap: () =>
    new HttpError(409, "image_cap", "Konversationen har för många skärmdumpar. Starta en ny konversation."),
};
