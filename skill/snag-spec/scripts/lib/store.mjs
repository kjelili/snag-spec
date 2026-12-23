// Local JSON store: one file, atomic writes, owner-only permissions. No network.
import fs from "node:fs";
import path from "node:path";

export class CliError extends Error {}

export function fail(message) {
  throw new CliError(message);
}

export function resolveStore(option, envName, defaultRelative) {
  return path.resolve(option || process.env[envName] || defaultRelative);
}

export function readStore(storePath, empty) {
  if (!fs.existsSync(storePath)) return structuredClone(empty);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
  } catch (error) {
    fail(`Data file ${storePath} is not valid JSON (${error.message}). Restore it from a backup before continuing.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) fail(`Data file ${storePath} is not a valid store.`);
  return { ...structuredClone(empty), ...parsed };
}

export function writeStore(storePath, data) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const temp = `${storePath}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temp, storePath);
}

export function writeOutput(file, content) {
  const abs = path.resolve(file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
  return abs;
}

export function readJsonArg(value, label = "--json") {
  const raw = value.startsWith("@") ? fs.readFileSync(value.slice(1), "utf8") : value === "-" ? fs.readFileSync(0, "utf8") : value;
  try {
    return JSON.parse(raw);
  } catch (error) {
    fail(`${label} is not valid JSON: ${error.message}`);
  }
}

export function readTextArg(value) {
  if (value === "-") return fs.readFileSync(0, "utf8");
  if (value?.startsWith("@")) return fs.readFileSync(value.slice(1), "utf8");
  return value;
}

export function isDirectRun(importMetaUrl, fileURLToPath) {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(importMetaUrl));
  } catch {
    return false;
  }
}

export function mainWrapper(run, ValidationError) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    const known =
      error instanceof CliError || (ValidationError && error instanceof ValidationError) || String(error?.code ?? "").startsWith("ERR_PARSE_ARGS");
    process.stderr.write(`error: ${error.message}\n`);
    if (!known) process.stderr.write(`${error.stack}\n`);
    process.exitCode = known ? 2 : 1;
  }
}

export const clean = (value, max = 500) =>
  String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max);

export const bullet = (items, empty = "none") => (items?.length ? items.map((i) => `- ${i}`).join("\n") : `- ${empty}`);

export const mdCell = (v) => String(v ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
