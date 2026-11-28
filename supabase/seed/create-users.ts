import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { z } from "zod";

const UserSpec = z.object({
  email: z.string().email(),
  full_name: z.string().min(1),
  role: z.enum(["admin", "user"]).default("user"),
});
const UsersSpec = z.array(UserSpec).min(1).max(20);

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Saknar miljövariabel ${name}`);
    process.exit(1);
  }
  return v;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%^*-_=+";

function generatePassword(length = 24): string {
  const out: string[] = [];
  while (out.length < length) {
    const buf = randomBytes(64);
    for (const b of buf) {
      if (b < 256 - (256 % ALPHABET.length)) out.push(ALPHABET[b % ALPHABET.length]!);
      if (out.length === length) break;
    }
  }
  const pw = out.join("");
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/[0-9]/.test(pw)) return generatePassword(length);
  return pw;
}

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [skriv JA för att bekräfta] `);
  rl.close();
  return answer.trim() === "JA";
}

async function main() {
  const url = requireEnv("SUPABASE_URL");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const users = UsersSpec.parse(JSON.parse(requireEnv("USERS_JSON")));

  const resetIdx = process.argv.indexOf("--reset");
  const resetEmail = resetIdx >= 0 ? process.argv[resetIdx + 1]?.toLowerCase() : undefined;

  const admins = users.filter((u) => u.role === "admin").length;
  if (!resetEmail && (users.length !== 6 || admins !== 1)) {
    console.warn(
      `Varning: specen anger 6 konton (1 admin, 5 user). USERS_JSON har ${users.length} konton och ${admins} admin.`,
    );
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const existing = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) if (u.email) existing.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 200) break;
  }

  const printed: { email: string; password: string }[] = [];

  if (resetEmail) {
    const id = existing.get(resetEmail);
    if (!id) {
      console.error(`Hittar ingen användare ${resetEmail}`);
      process.exit(1);
    }
    if (!(await confirm(`Återställ lösenordet för ${resetEmail}?`))) {
      console.log("Avbrutet.");
      return;
    }
    const password = generatePassword();
    const { error } = await supabase.auth.admin.updateUserById(id, { password });
    if (error) throw error;
    printed.push({ email: resetEmail, password });
  } else {
    for (const spec of users) {
      const email = spec.email.toLowerCase();
      if (existing.has(email)) {
        console.log(`Hoppar över ${email} (finns redan)`);
        continue;
      }
      const password = generatePassword();
      const { data, error } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: spec.full_name },
      });
      if (error || !data.user) throw error ?? new Error("createUser returnerade ingen användare");
      const { error: pErr } = await supabase.from("profiles").insert({
        id: data.user.id,
        email,
        full_name: spec.full_name,
        role: spec.role,
      });
      if (pErr) {
        await supabase.auth.admin.deleteUser(data.user.id);
        throw pErr;
      }
      printed.push({ email, password });
    }
  }

  if (printed.length === 0) {
    console.log("Inga nya konton skapades.");
    return;
  }
  console.log("\nLeverera lösenorden separat (inte via e-post i klartext). De visas bara nu:\n");
  for (const p of printed) console.log(`${p.email}\t${p.password}`);
  console.log("");
}

main().catch((err) => {
  console.error("Fel:", err instanceof Error ? err.message : err);
  process.exit(1);
});
