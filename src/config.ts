import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

export const MAX_CONFIG_BYTES = 65_536;
export interface Cost { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface ModelConfig {
  id: string; name: string; contextWindow: number; cost: Cost;
  input: ("text" | "image")[];
  compat?: { imageInput?: "assets" | "images" | "state-image-urls"; sendImageOptInHeader?: boolean };
}
export interface EndpointConfig { id: string; name: string; baseUrl: string; apiKeyEnv?: string; models: ModelConfig[] }
export interface Config { version: 1; providers: EndpointConfig[] }

function fail(code: string): never { throw new Error(`system-one-provider: ${code}`); }
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("expected_object");
  if (Object.keys(value).some(key => !keys.includes(key))) fail("unknown_field");
  return value as Record<string, unknown>;
}
function text(value: unknown, max = 256): string {
  if (typeof value !== "string" || !value.length || value.length > max || value.trim() !== value || /[\x00-\x1f\x7f]/u.test(value)) fail("invalid_string");
  return value;
}
function list(value: unknown, min: number, max: number): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail("invalid_list_size");
  return value;
}
function unique(values: string[]): void {
  if (new Set(values).size !== values.length) fail("duplicate_id");
}
function endpoint(value: unknown): string {
  const raw = text(value, 2048);
  if (raw.includes("\\")) fail("invalid_base_url");
  let url: URL;
  try { url = new URL(raw); } catch { return fail("invalid_base_url"); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) fail("https_required_except_loopback");
  if (url.username || url.password || url.search || url.hash || /\/systemone\/*$/u.test(url.pathname)) fail("invalid_base_url");
  return url.href.replace(/\/+$/u, "");
}
function model(value: unknown): ModelConfig {
  const m = object(value, ["id", "name", "contextWindow", "cost", "input", "compat"]);
  const id = text(m.id);
  if (!Number.isSafeInteger(m.contextWindow) || (m.contextWindow as number) < 1 || (m.contextWindow as number) > 2_147_483_647) fail("invalid_context_window");
  const cost: Cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  if (m.cost !== undefined) {
    const c = object(m.cost, Object.keys(cost));
    for (const key of Object.keys(cost) as (keyof Cost)[]) {
      if (typeof c[key] !== "number" || !Number.isFinite(c[key]) || (c[key] as number) < 0) fail("invalid_cost");
      cost[key] = c[key] as number;
    }
  }
  const input = m.input === undefined ? ["text"] : list(m.input, 1, 2);
  if (input[0] !== "text" || (input.length === 2 && input[1] !== "image")) fail("invalid_model_input");
  let compat: ModelConfig["compat"];
  if (m.compat !== undefined) {
    const c = object(m.compat, ["imageInput", "sendImageOptInHeader"]);
    if (!input.includes("image")) fail("image_compat_requires_image_input");
    if (c.imageInput !== undefined && !["assets", "images", "state-image-urls"].includes(c.imageInput as string)) fail("invalid_image_input_format");
    if (c.sendImageOptInHeader !== undefined && typeof c.sendImageOptInHeader !== "boolean") fail("invalid_image_opt_in_header");
    compat = c as ModelConfig["compat"];
  }
  return { id, name: m.name === undefined ? id : text(m.name), contextWindow: m.contextWindow as number, cost, input: input as ModelConfig["input"], ...(compat ? { compat } : {}) };
}
/** Closed, versioned configuration. Validate the whole file before registering anything. */
export function parseConfig(value: unknown): Config {
  const root = object(value, ["version", "providers"]);
  if (root.version !== 1) fail("unsupported_version");
  const providers = list(root.providers, 0, 16).map(value => {
    const p = object(value, ["id", "name", "baseUrl", "apiKeyEnv", "models"]);
    const id = text(p.id);
    if (!/^[A-Za-z][A-Za-z0-9._-]{0,63}$/u.test(id)) fail("invalid_provider_id");
    const models = list(p.models, 1, 64).map(model);
    unique(models.map(m => m.id));
    const apiKeyEnv = p.apiKeyEnv === undefined ? undefined : text(p.apiKeyEnv, 128);
    if (apiKeyEnv !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(apiKeyEnv)) fail("invalid_api_key_env");
    return { id, name: p.name === undefined ? id : text(p.name), baseUrl: endpoint(p.baseUrl), apiKeyEnv, models };
  });
  unique(providers.map(p => p.id));
  return { version: 1, providers };
}
/** User-level file only. Missing means inert; malformed/unreadable means fail closed. */
export function readConfig(agentDir: string): Config {
  let fd: number;
  try { fd = openSync(join(agentDir, "system-one.json"), constants.O_RDONLY | constants.O_NONBLOCK); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, providers: [] };
    return fail("config_read_failed");
  }
  let bytes: Buffer;
  try {
    if (!fstatSync(fd).isFile()) fail("config_not_regular_file");
    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const n = readSync(fd, buffer, length, buffer.length - length, null);
      if (!n) break;
      length += n;
    }
    if (length > MAX_CONFIG_BYTES) fail("config_too_large");
    bytes = buffer.subarray(0, length);
  } catch { return fail("config_read_failed_or_too_large"); }
  finally { closeSync(fd); }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return fail("invalid_json"); }
  return parseConfig(value);
}
