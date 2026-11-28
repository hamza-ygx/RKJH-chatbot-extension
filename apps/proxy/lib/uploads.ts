import { createHash, randomUUID } from "node:crypto";
import type { UploadRef } from "@rkjh/shared";
import { Errors } from "./errors.js";
import { db } from "./supabase.js";

export function bucketFor(kind: UploadRef["kind"]): "screens" | "documents" {
  return kind === "image" ? "screens" : "documents";
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

export async function createUploadSlot(
  userId: string,
  conversationId: string,
  kind: UploadRef["kind"],
  mediaType: string,
) {
  const ext = EXT[mediaType];
  if (!ext) throw Errors.badRequest("Filtypen stöds inte.");
  if (kind === "image" && mediaType === "application/pdf") throw Errors.badRequest("Fel filtyp för skärmdump.");
  const bucket = bucketFor(kind);
  const path = `${userId}/${conversationId}/${randomUUID()}.${ext}`;
  const { data, error } = await db().storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) throw new Error(`createSignedUploadUrl: ${error?.message}`);
  return { bucket, path, token: data.token, signedUrl: data.signedUrl };
}

export type MediaCache = Map<string, Buffer>;

// Per-request cache only: a warm instance must never serve media that retention has deleted.
export async function downloadObject(bucket: string, path: string, cache?: MediaCache): Promise<Buffer> {
  const key = `${bucket}/${path}`;
  const hit = cache?.get(key);
  if (hit) return hit;
  const { data, error } = await db().storage.from(bucket).download(path);
  if (error || !data) throw new Error(`storage download ${bucket}: ${error?.message}`);
  const buf = Buffer.from(await data.arrayBuffer());
  cache?.set(key, buf);
  return buf;
}

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export async function verifyUpload(ref: UploadRef, userId: string, conversationId: string, cache?: MediaCache): Promise<Buffer> {
  const prefix = `${userId}/${conversationId}/`;
  const ext = EXT[ref.media_type];
  const re = new RegExp(`^${prefix}[0-9a-f-]{36}\\.${ext}$`);
  if (!ext || !re.test(ref.path)) throw Errors.forbidden();
  const buf = await downloadObject(bucketFor(ref.kind), ref.path, cache);
  if (buf.length !== ref.bytes || sha256(buf) !== ref.sha256) {
    throw Errors.badRequest("Uppladdad fil matchar inte angiven kontrollsumma.");
  }
  if (ref.media_type === "application/pdf" && buf.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw Errors.badRequest("Filen är inte en giltig PDF.");
  }
  return buf;
}
