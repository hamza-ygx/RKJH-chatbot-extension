import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

function extensionKey(): string | undefined {
  if (process.env.WXT_PUBLIC_EXTENSION_KEY) return process.env.WXT_PUBLIC_EXTENSION_KEY;
  try {
    return readFileSync(new URL("./keys/extension-public.b64", import.meta.url), "utf8").trim();
  } catch {
    return undefined;
  }
}

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: ".",
  outDir: ".output",
  vite: () => ({
    plugins: [tailwindcss()],
    envDir: "../..",
  }),
  manifest: {
    name: "RKJH Chatbot",
    description: "AI-stöd för revisorer bredvid Senseworks. Läser skärmen, föreslår text — klickar och sparar aldrig.",
    default_locale: undefined,
    key: extensionKey(),
    minimum_chrome_version: "116",
    permissions: ["sidePanel", "storage", "activeTab", "scripting", "tabs"],
    host_permissions: ["https://senseworks.app/*", "https://*.senseworks.app/*"],
    action: { default_title: "RKJH Chatbot" },
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+Shift+K" },
        description: "Öppna RKJH Chatbot och ge skärmdumpsåtkomst för fliken",
      },
    },
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  },
});
