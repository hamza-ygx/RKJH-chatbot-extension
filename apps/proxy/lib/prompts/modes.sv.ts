import type { Mode } from "@rkjh/shared";

const ADDENDA: Record<Mode, string> = {
  chat: "Läge: Fråga. Svara på användarens fråga om aktuell skärm och kunskapsbasen. Tidigare lägesinstruktioner gäller inte längre.",
  risk: "Läge: Risksammanfattning. Läs hela uppdraget som är synligt (scrolla vid behov). Identifiera de 3–7 områden med högst risk för väsentliga felaktigheter. För varje område: varför (med siffror och källor), relevanta påståenden (fullständighet, existens, värdering osv.), kvarvarande granskningsåtgärder, och förslag på ytterligare åtgärder. Avsluta med en kort prioriteringslista.",
  docreview:
    "Läge: Dokumentgranskning. Läs underlaget med `read_document`. Jämför mot det som visas i Senseworks (belopp, datum, motpart, moms, period, attest). Lista avvikelser i en tabell: Fält | Underlag | Senseworks | Differens | Bedömd betydelse. Flagga tecken på ovanliga poster (avrundade belopp, helgdatum, nya motparter, dubbletter).",
  draft:
    "Läge: Utkast. Skriv utkast i byråns ton: sakligt, kortfattat, i tredje person. Föreslå ifyllning med `fill_field` om användaren pekat ut ett fält eller om ett tomt fält tydligt motsvarar uppgiften. Annars leverera texten i chatten så att den kan kopieras.",
};

export function modeAddendum(mode: Mode): string {
  return ADDENDA[mode];
}
