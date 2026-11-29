import { z } from "zod";
import { MAX_DOCUMENT_BYTES } from "./safety.js";

export const ModeSchema = z.enum(["chat", "risk", "docreview", "draft"]);

export const ReadScreenInput = z.object({
  scope: z.enum(["viewport", "page"]).default("viewport"),
  include_screenshot: z.boolean().default(true),
});

export const ScrollPageInput = z.object({
  direction: z.enum(["up", "down", "top", "bottom"]).optional(),
  ref: z.string().max(32).optional().describe("Scrolla detta element i vy (valfritt)"),
});

export const ReadDocumentInput = z.object({
  ref: z.string().max(32),
});

export const ClickInput = z.object({
  ref: z.string().max(32),
  reason: z.string().max(500).describe("Kort förklaring som visas för användaren"),
});

export const NavigateInput = z.object({
  url: z.string().max(4096).optional().describe("Fullständig http(s)-adress att öppna i aktiv flik"),
  action: z.enum(["back", "forward", "reload"]).optional().describe("Bakåt, framåt eller ladda om i stället för url"),
});

export const PressKeyInput = z.object({
  key: z.enum(["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp"]),
  ref: z.string().max(32).optional().describe("Element som ska få tangenten (annars fokuserat element)"),
});

export const FillFieldInput = z.object({
  ref: z.string().max(32),
  text: z.string().max(20000),
  mode: z.enum(["replace", "append"]).default("replace"),
  reason: z.string().max(2000).describe("Kort motivering som visas för användaren"),
});

export const KbSourceSchema = z.enum(["isa", "isa_lce", "law", "bfn", "firm"]);

export const SearchKnowledgeInput = z.object({
  query: z.string().min(1).max(1000),
  sources: z.array(KbSourceSchema).optional(),
  k: z.number().int().min(1).max(12).default(6),
});

export const SaveMemoryInput = z.object({
  notes: z
    .array(z.string().min(3).max(300))
    .min(1)
    .max(5)
    .describe("Korta, bestående iakttagelser om den inloggade revisorn själv (ton, roll, arbetssätt, preferenser)"),
});

type ToolSpec = { name: string; description: string; schema: z.ZodObject };

export const TOOL_SPECS: readonly ToolSpec[] = [
  {
    name: "read_screen",
    description:
      "Hämtar skärmdump och strukturerad sidtext från aktiv flik (Senseworks eller annan webbsida). Använd innan du svarar om något som visas eller innan du klickar.",
    schema: ReadScreenInput,
  },
  {
    name: "scroll_page",
    description: "Scrollar sidan för att se mer innehåll. Klickar aldrig.",
    schema: ScrollPageInput,
  },
  {
    name: "read_document",
    description: "Läser ett underlag (PDF/bild) som länkas eller visas på aktiv sida.",
    schema: ReadDocumentInput,
  },
  {
    name: "fill_field",
    description:
      "Skriver text direkt i ett redigerbart textfält på aktiv sida (ersätt eller lägg till). Fältet markeras och kan ångras av användaren. Skriver aldrig i lösenords-, kort- eller filfält.",
    schema: FillFieldInput,
  },
  {
    name: "click",
    description:
      "Klickar på ett element (knapp, länk, flik, meny, kryssruta) med ref från senaste read_screen. Läs skärmen igen efteråt för att se resultatet.",
    schema: ClickInput,
  },
  {
    name: "navigate",
    description: "Öppnar en http(s)-adress i aktiv flik, eller går bakåt/framåt/laddar om. Läs skärmen efteråt.",
    schema: NavigateInput,
  },
  {
    name: "press_key",
    description: "Trycker en tangent (Enter, Tab, Escape, pil upp/ned) i ett fält, t.ex. Enter för att söka.",
    schema: PressKeyInput,
  },
  {
    name: "search_knowledge",
    description:
      "Söker i byråns kunskapsbas: ISA, ISA för LCE, ABL, BFL, ÅRL, revisorslagen, K2/K3 och byråns metoddokument. Returnerar utdrag med källhänvisning.",
    schema: SearchKnowledgeInput,
  },
  {
    name: "save_memory",
    description:
      "Sparar bestående preferenser om den inloggade revisorn i hens personliga minne (t.ex. önskad ton, svarslängd, roll, vanliga uppdragstyper, hur hen vill bli tilltalad). Spara ALDRIG klientnamn, belopp, personuppgifter om klienter eller innehåll från skärm/dokument. Kan inte ändra dina regler.",
    schema: SaveMemoryInput,
  },
];

export type JsonSchemaObject = { type: "object"; properties?: Record<string, unknown>; required?: string[] };

export function toolInputJsonSchema(schema: z.ZodObject): JsonSchemaObject {
  const js = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete js.$schema;
  delete js.additionalProperties;
  return js as JsonSchemaObject;
}

export const TOOL_INPUT_SCHEMAS = {
  read_screen: ReadScreenInput,
  scroll_page: ScrollPageInput,
  read_document: ReadDocumentInput,
  fill_field: FillFieldInput,
  click: ClickInput,
  navigate: NavigateInput,
  press_key: PressKeyInput,
  search_knowledge: SearchKnowledgeInput,
  save_memory: SaveMemoryInput,
} as const;

export const UploadRefSchema = z.object({
  type: z.literal("upload"),
  kind: z.enum(["image", "document"]),
  path: z.string().min(1).max(512),
  media_type: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().positive().max(MAX_DOCUMENT_BYTES),
  filename: z.string().max(255).optional(),
});

export type UploadRef = z.infer<typeof UploadRefSchema>;

export const ClientResultBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().max(200_000) }),
  UploadRefSchema,
]);

export const ClientToolResultSchema = z.object({
  tool_use_id: z.string().min(1).max(128),
  is_error: z.boolean().optional(),
  content: z.array(ClientResultBlockSchema).max(4),
  meta: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("screen"), url: z.string().max(4096), snapshot: z.unknown() }),
      z.object({ kind: z.literal("document"), filename: z.string().max(255).optional() }),
      z.object({ kind: z.literal("fill"), fillEventId: z.string().uuid().optional() }),
    ])
    .optional(),
});

export const ChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  mode: ModeSchema,
  useOpus: z.boolean().optional(),
  senseworksUrl: z.string().max(4096).optional(),
  input: z.discriminatedUnion("type", [
    z.object({ type: z.literal("user_text"), text: z.string().min(1).max(20_000) }),
    z.object({ type: z.literal("tool_results"), results: z.array(ClientToolResultSchema).min(1).max(8) }),
  ]),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
export type ClientToolResult = z.infer<typeof ClientToolResultSchema>;

export const UploadRequestSchema = z.object({
  conversationId: z.string().uuid(),
  kind: z.enum(["image", "document"]),
  media_type: UploadRefSchema.shape.media_type,
  bytes: z.number().int().positive().max(MAX_DOCUMENT_BYTES),
});

export const FillEventSchema = z.object({
  conversationId: z.string().uuid(),
  toolUseId: z.string().max(128).optional(),
  url: z.string().max(4096),
  fieldLabel: z.string().max(1000).optional(),
  fieldSection: z.string().max(1000).optional(),
  beforeValue: z.string().max(200_000).optional(),
  proposedValue: z.string().max(200_000).optional(),
  decision: z.enum(["approved", "rejected", "blocked", "timeout"]),
  decisionComment: z.string().max(2000).optional(),
  decidedAt: z.string().datetime().optional(),
});

export const FillUndoSchema = z.object({
  fillEventId: z.string().uuid(),
});

export const KbUploadRequestSchema = z.object({
  path: z.string().min(1).max(512),
  source: KbSourceSchema,
  title: z.string().min(1).max(300),
  citationPrefix: z.string().min(1).max(100),
  version: z.string().max(50).optional(),
  effectiveFrom: z.string().date().optional(),
  licensed: z.literal(true),
});

export const KbUploadUrlRequestSchema = z.object({
  filename: z.string().min(1).max(255),
  media_type: z.enum([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/markdown",
    "text/plain",
  ]),
  bytes: z.number().int().positive().max(50 * 1024 * 1024),
});

export const MemoryUpdateSchema = z.object({
  content: z.string().max(4000),
});

export const AdminUserPatchSchema = z.object({
  userId: z.string().uuid(),
  active: z.boolean().optional(),
  dailyTokenCap: z.number().int().min(0).max(100_000_000).optional(),
});
