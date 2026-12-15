// Moves every photo and video from Cloudinary to Cloudflare R2, in two safe steps.
//
//   npx tsx --env-file=.env scripts/migrate-to-r2.ts upload
//       Finds every Cloudinary link in the database and in the code, downloads each file, makes the sizes the shop needs,
//       uploads them to R2 and checks that each one opens from its public address. Changes nothing on the live site.
//       Safe to run again: it only does the files that are not done yet (add --force to redo everything).
//
//   npx tsx --env-file=.env scripts/migrate-to-r2.ts switch            shows what would change in the database and the code
//   npx tsx --env-file=.env scripts/migrate-to-r2.ts switch --apply    makes the change (the old values are saved first)
//
//   npx tsx --env-file=.env scripts/migrate-to-r2.ts restore <backup file> --apply    puts the old database values back
//   npx tsx --env-file=.env scripts/migrate-to-r2.ts rehost <old address> <new address> [--apply]
//       Changes only the address part of every R2 link, e.g. when the bucket moves from the r2.dev address to your own domain.
//
// The database it works on is the one named in PRISMA_DATABASE_URL of the .env file. The R2_* settings must be in .env too.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { makeVariants } from "../src/lib/image-variants";
import { getR2, publicUrlFor, putObject } from "../src/lib/r2";

const prisma = new PrismaClient();
const OUT = "scratch/r2-migration";
const MAPPING_FILE = path.join(OUT, "mapping.json");
const SOURCE_FILES = ["src/lib/reels.ts", "prisma/seed-images.json"];
const CLOUD_URL = /https:\/\/res\.cloudinary\.com\/[a-z0-9_-]+\/(?:image|video)\/upload\/(?:v\d+\/)?[^"'\s,)}{\\<>]+/gi;
const args = process.argv.slice(2);
const mode = args[0];
const apply = args.includes("--apply");
const force = args.includes("--force");

type Mapping = Record<string, string>;
const loadMapping = (): Mapping => (existsSync(MAPPING_FILE) ? JSON.parse(readFileSync(MAPPING_FILE, "utf8")) : {});
const DEAD_FILE = path.join(OUT, "dead-links.json");
const loadDead = (): Record<string, string> => (existsSync(DEAD_FILE) ? JSON.parse(readFileSync(DEAD_FILE, "utf8")) : {});
const saveMapping = (m: Mapping) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(MAPPING_FILE, JSON.stringify(m, null, 1));
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mb = (n: number) => (n / 1024 / 1024).toFixed(1) + " MB";

// ───────────────────────── where links live ─────────────────────────

interface Column {
  table: string;
  column: string;
  kind: "text" | "array" | "json" | "jsonb";
  pk: string;
}

async function findColumns(): Promise<Column[]> {
  const cols: { table_name: string; column_name: string; data_type: string; udt_name: string }[] = await prisma.$queryRawUnsafe(
    `select table_name, column_name, data_type, udt_name from information_schema.columns
     where table_schema = 'public' and table_name <> '_prisma_migrations'
       and (data_type in ('text', 'character varying', 'json', 'jsonb') or udt_name in ('_text', '_varchar'))
     order by 1, 2`,
  );
  const pks: { table_name: string; column_name: string }[] = await prisma.$queryRawUnsafe(
    `select kcu.table_name, kcu.column_name from information_schema.table_constraints tc
     join information_schema.key_column_usage kcu on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
     where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema = 'public'`,
  );
  const pkOf = new Map<string, string[]>();
  for (const p of pks) pkOf.set(p.table_name, [...(pkOf.get(p.table_name) ?? []), p.column_name]);
  const out: Column[] = [];
  for (const c of cols) {
    const keys = pkOf.get(c.table_name) ?? [];
    if (keys.length !== 1) continue; // none of our tables with photo links has a combined key
    const kind: Column["kind"] = c.udt_name === "_text" || c.udt_name === "_varchar" ? "array" : c.data_type === "jsonb" ? "jsonb" : c.data_type === "json" ? "json" : "text";
    out.push({ table: c.table_name, column: c.column_name, kind, pk: keys[0] });
  }
  return out;
}

interface Hit {
  col: Column;
  id: string;
  before: string | string[];
}

/** Every row that holds a link containing `needle`. */
async function findRows(cols: Column[], needle: string): Promise<Hit[]> {
  const hits: Hit[] = [];
  for (const col of cols) {
    const k = `"${col.column}"`;
    const test = col.kind === "array" ? `array_to_string(${k}, ',')` : `${k}::text`;
    const sel = col.kind === "array" ? k : `${k}::text`;
    const rows: { id: string; v: string | string[] }[] = await prisma.$queryRawUnsafe(`select "${col.pk}" as id, ${sel} as v from "${col.table}" where ${test} like $1`, `%${needle}%`);
    for (const r of rows) hits.push({ col, id: String(r.id), before: r.v });
  }
  return hits;
}

const urlsIn = (v: string | string[]) => [...(Array.isArray(v) ? v.join("\n") : v).matchAll(CLOUD_URL)].map((m) => m[0]);

// ───────────────────────── upload ─────────────────────────

const MIME: Record<string, string> = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };

async function download(url: string): Promise<Buffer> {
  let last = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      last = `HTTP ${res.status}`;
      if (res.status === 404) break;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    await sleep(800 * attempt);
  }
  throw new Error(`download failed (${last})`);
}

/** Moves one file. Returns its new public link. */
async function moveOne(url: string): Promise<string> {
  const m = /^https:\/\/res\.cloudinary\.com\/[^/]+\/(image|video)\/upload\/(?:v\d+\/)?(.+)$/i.exec(url);
  if (!m) throw new Error("not a Cloudinary link");
  const type = m[1].toLowerCase();
  const rest = decodeURIComponent(m[2]);
  const ext = /\.([a-z0-9]+)$/i.exec(rest)?.[1].toLowerCase() ?? "";
  const id = rest.replace(/\.[a-z0-9]+$/i, "");
  const data = await download(url);

  // Videos, and the still frames shown before a reel plays, are stored exactly as they are.
  if (type === "video" || id.startsWith("chique-bags/reels/")) {
    const key = `media/${id}.${ext || (type === "video" ? "mp4" : "jpg")}`;
    return putObject(key, data, MIME[ext] ?? "application/octet-stream");
  }
  const variants = await makeVariants(data, 80);
  const urls = await Promise.all(variants.map((v) => putObject(`img/${id}/${v.width}.webp`, v.data, "image/webp")));
  return urls[urls.length - 1];
}

async function verify(newUrl: string): Promise<string | null> {
  try {
    const res = await fetch(newUrl, { method: "HEAD" });
    if (!res.ok) return `HTTP ${res.status}`;
    if (Number(res.headers.get("content-length") ?? 1) === 0) return "empty file";
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function upload() {
  const r2 = getR2();
  if (!r2) throw new Error("The R2 settings are missing from .env. Needed: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL (see docs/r2-setup.md).");
  console.log(`R2 bucket: ${r2.bucket}   public address: ${r2.publicUrl}`);

  // Quick test first, so a wrong key or address stops the run in seconds, not after 600 files.
  const probeKey = "migration-test/hello.txt";
  await putObject(probeKey, Buffer.from("hello"), "text/plain");
  const probe = await verify(publicUrlFor(probeKey));
  if (probe) throw new Error(`The test file was saved in R2 but cannot be opened from ${publicUrlFor(probeKey)} (${probe}). Check that public access / the custom domain is switched on for the bucket.`);
  console.log("Test file saved and opens from the public address: OK");

  const urls = new Set<string>();
  for (const hit of await findRows(await findColumns(), "res.cloudinary.com")) for (const u of urlsIn(hit.before)) urls.add(u);
  for (const f of SOURCE_FILES) if (existsSync(f)) for (const u of urlsIn(readFileSync(f, "utf8"))) urls.add(u);
  console.log(`Cloudinary links found: ${urls.size}`);

  const mapping = loadMapping();
  // A copy made for a different bucket address (for example during a trial) does not count: it is done again.
  const todo = [...urls].filter((u) => force || !mapping[u]?.startsWith(`${r2.publicUrl}/`));
  console.log(`Already moved: ${urls.size - todo.length}. To do now: ${todo.length}`);
  const failed: { url: string; why: string }[] = [];
  const dead = loadDead(); // links that no longer exist on Cloudinary: already broken on the live site, so they are left alone
  let done = 0;
  const started = Date.now();
  const queue = [...todo];
  async function worker() {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        const newUrl = await moveOne(url);
        const bad = await verify(newUrl);
        if (bad) throw new Error(`uploaded but does not open (${bad})`);
        mapping[url] = newUrl;
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (why.includes("HTTP 404")) dead[url] = why;
        else failed.push({ url, why });
      }
      done++;
      if (done % 20 === 0 || done === todo.length) {
        saveMapping(mapping);
        const per = (Date.now() - started) / done / 1000;
        console.log(`  ${done}/${todo.length} done, ${failed.length} failed, about ${Math.ceil((per * (todo.length - done)) / 60)} min left`);
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  saveMapping(mapping);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(DEAD_FILE, JSON.stringify(dead, null, 1));
  console.log(`\nMoved ${Object.keys(mapping).length} of ${urls.size} links. Mapping saved in ${MAPPING_FILE}`);
  const deadNow = Object.keys(dead).filter((u) => urls.has(u));
  if (deadNow.length) {
    console.log(`\n${deadNow.length} links point to files that no longer exist on Cloudinary (they are broken on the live site too, so they are skipped):`);
    for (const u of deadNow.slice(0, 10)) console.log("  " + u);
  }
  if (failed.length) {
    console.log(`\n${failed.length} FAILED (run the same command again to retry them):`);
    for (const f of failed.slice(0, 20)) console.log(`  ${f.url}\n    ${f.why}`);
    process.exitCode = 1;
  } else console.log("\nEverything is in R2 and opens. Next: run the 'switch' step.");
}

// ───────────────────────── switch / rehost / restore ─────────────────────────

/** Rewrites text with `convert`; used for the database and for the code files. */
async function rewrite(convert: (text: string) => string, needle: string) {
  const cols = await findColumns();
  const hits = await findRows(cols, needle);
  const plan = hits
    .map((h) => ({ ...h, after: Array.isArray(h.before) ? h.before.map(convert) : convert(h.before) }))
    .filter((p) => JSON.stringify(p.after) !== JSON.stringify(p.before));
  const perColumn = new Map<string, number>();
  for (const p of plan) perColumn.set(`${p.col.table}.${p.col.column}`, (perColumn.get(`${p.col.table}.${p.col.column}`) ?? 0) + 1);
  console.log(`Database rows to change: ${plan.length}`);
  for (const [k, n] of perColumn) console.log(`  ${k}: ${n}`);

  const files = SOURCE_FILES.filter((f) => existsSync(f)).map((f) => ({ f, before: readFileSync(f, "utf8") })).map((x) => ({ ...x, after: convert(x.before) })).filter((x) => x.after !== x.before);
  for (const x of files) console.log(`  code file to change: ${x.f}`);

  if (!apply) {
    console.log("\nNothing was changed. Add --apply to make the change.");
    return;
  }
  mkdirSync(OUT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = path.join(OUT, `db-before-${stamp}.json`);
  writeFileSync(backup, JSON.stringify(plan.map((p) => ({ table: p.col.table, column: p.col.column, kind: p.col.kind, pk: p.col.pk, id: p.id, before: p.before })), null, 1));
  console.log(`Old values saved in ${backup}`);
  await prisma.$transaction(
    async (tx) => {
      for (const p of plan) await writeValue(tx, p.col, p.id, p.after);
    },
    { timeout: 180000 },
  );
  for (const x of files) writeFileSync(x.f, x.after);
  console.log("DONE. The database and the code files now point at the new addresses.");
}

async function writeValue(tx: Pick<PrismaClient, "$executeRawUnsafe">, col: Column, id: string, value: string | string[]) {
  const sql = (cast: string) => `update "${col.table}" set "${col.column}" = $1${cast} where "${col.pk}" = $2`;
  if (col.kind === "array") await tx.$executeRawUnsafe(sql("::text[]"), value, id);
  else if (col.kind === "jsonb") await tx.$executeRawUnsafe(sql("::jsonb"), value, id);
  else if (col.kind === "json") await tx.$executeRawUnsafe(sql("::json"), value, id);
  else await tx.$executeRawUnsafe(sql(""), value, id);
}

async function switchToR2() {
  const mapping = loadMapping();
  if (Object.keys(mapping).length === 0) throw new Error("Nothing has been uploaded yet. Run the 'upload' step first.");
  const missing = new Set<string>();
  const dead = loadDead();
  const convert = (text: string) =>
    text.replace(CLOUD_URL, (u) => {
      if (mapping[u]) return mapping[u];
      if (!dead[u]) missing.add(u);
      return u;
    });
  await rewriteChecked(convert, missing);
}

async function rewriteChecked(convert: (t: string) => string, missing: Set<string>) {
  // A dry look first: collects `missing` without touching anything.
  const cols = await findColumns();
  for (const h of await findRows(cols, "res.cloudinary.com")) (Array.isArray(h.before) ? h.before : [h.before]).forEach(convert);
  for (const f of SOURCE_FILES) if (existsSync(f)) convert(readFileSync(f, "utf8"));
  if (missing.size) {
    console.log(`${missing.size} links have no copy in R2 yet, so nothing was changed. Run 'upload' again first. First few:`);
    for (const u of [...missing].slice(0, 10)) console.log("  " + u);
    process.exitCode = 1;
    return;
  }
  await rewrite(convert, "res.cloudinary.com");
}

async function rehost() {
  const [, from, to] = args;
  if (!from || !to || from.startsWith("--") || to.startsWith("--")) throw new Error("Usage: rehost <old address> <new address> [--apply]");
  const a = from.replace(/\/+$/, "");
  const b = to.replace(/\/+$/, "");
  await rewrite((text) => text.split(a + "/").join(b + "/"), a);
  if (apply) {
    const m = loadMapping();
    for (const k of Object.keys(m)) m[k] = m[k].startsWith(a + "/") ? b + m[k].slice(a.length) : m[k];
    saveMapping(m);
  }
}

async function restore() {
  const file = args[1];
  if (!file || file.startsWith("--")) throw new Error("Usage: restore <backup file> --apply");
  const rows: { table: string; column: string; kind: Column["kind"]; pk: string; id: string; before: string | string[] }[] = JSON.parse(readFileSync(file, "utf8"));
  console.log(`${rows.length} rows would be put back to their old values.`);
  if (!apply) return console.log("Nothing was changed. Add --apply to do it.");
  await prisma.$transaction(
    async (tx) => {
      for (const r of rows) await writeValue(tx, { table: r.table, column: r.column, kind: r.kind, pk: r.pk }, r.id, r.before);
    },
    { timeout: 180000 },
  );
  console.log("DONE. The old values are back. (Code files are not touched: use git to undo those.)");
}

async function main() {
  const host = (process.env.PRISMA_DATABASE_URL ?? "").replace(/^[a-z]+:\/\/[^@]*@/, "").split("/")[0];
  console.log(`database: ${host || "(none set)"}   step: ${mode ?? "(none)"}${apply ? "  --apply" : ""}`);
  if (mode === "upload") await upload();
  else if (mode === "switch") await switchToR2();
  else if (mode === "rehost") await rehost();
  else if (mode === "restore") await restore();
  else console.log("Steps: upload | switch [--apply] | rehost <old> <new> [--apply] | restore <file> --apply");
}

main()
  .catch((e) => {
    console.error("\nStopped:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
