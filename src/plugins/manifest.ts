import { API_VERSION, PERMISSIONS, type Manifest, type Permission } from "./types";

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
export const MAX_CODE = 500_000;

/** Validate a manifest.json. Returns the cleaned manifest or a message that explains what is wrong. */
export function parseManifest(raw: unknown): { ok: true; manifest: Manifest } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "manifest.json must be a JSON object." };
  const m = raw as Record<string, unknown>;
  const str = (k: string, max: number) => (typeof m[k] === "string" && (m[k] as string).trim() && (m[k] as string).length <= max ? (m[k] as string).trim() : null);
  const id = str("id", 40), name = str("name", 60), version = str("version", 20);
  if (!id || !ID.test(id)) return { ok: false, error: "\"id\" must be 2-40 characters: lower-case letters, digits and dashes." };
  if (!name) return { ok: false, error: "\"name\" is missing." };
  if (!version) return { ok: false, error: "\"version\" is missing." };
  if (m.apiVersion !== API_VERSION) return { ok: false, error: `This plugin needs API version ${String(m.apiVersion)}; this app provides version ${API_VERSION}.` };
  const main = m.main === undefined ? "main.js" : m.main;
  if (typeof main !== "string" || !/^[A-Za-z0-9_.-]+\.js$/.test(main) || main.includes("..")) return { ok: false, error: "\"main\" must be a plain file name ending in .js (no folders)." };
  const perms = m.permissions === undefined ? [] : m.permissions;
  if (!Array.isArray(perms)) return { ok: false, error: "\"permissions\" must be a list." };
  for (const p of perms) if (typeof p !== "string" || !(p in PERMISSIONS)) return { ok: false, error: `Unknown permission ${JSON.stringify(p)}. Known: ${Object.keys(PERMISSIONS).join(", ")}.` };
  const description = typeof m.description === "string" ? m.description.slice(0, 300) : "";
  return { ok: true, manifest: { id, name, version, description, apiVersion: API_VERSION, main, permissions: [...new Set(perms as Permission[])].sort() } };
}
/** Stable text of what the user approved; if a plugin later asks for more, the signature changes and it must be approved again. */
export const grantSignature = (m: Manifest) => m.permissions.join(",");
