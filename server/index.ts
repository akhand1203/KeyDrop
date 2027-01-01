import "dotenv/config";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { Pool } from "pg";
import { createHmac, randomBytes, randomInt, randomUUID } from "crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: process.env.CLIENT_URL ?? "http://localhost:3000" }));
app.use(express.json());

const db = new Pool({ connectionString: process.env.DATABASE_URL });
db.on("error", (e) => console.error("Database connection error", e.message));

const secret = process.env.KEY_SECRET;
if (!secret) throw new Error("KEY_SECRET is missing");

const s3 = new S3Client({
  endpoint: process.env.B2_ENDPOINT,
  region: process.env.B2_REGION,
  credentials: {
    accessKeyId: process.env.B2_KEY_ID!,
    secretAccessKey: process.env.B2_APP_KEY!,
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
const Bucket = process.env.B2_BUCKET!;
const MAX_SIZE = 100 * 1024 * 1024; // 100 MB per file

// ---------- Keys ----------
const hash = (value: string) => createHmac("sha256", secret).update(value).digest("hex");

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newShareKey = () =>
  Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)])
    .join("")
    .match(/.{4}/g)!
    .join("-");

async function findOwnSpace(ownerKey = "") {
  const { rows } = await db.query(
    "select id from share_spaces where owner_hash = $1 and revoked_at is null and expires_at > now()",
    [hash(ownerKey)]
  );
  return rows[0]?.id as string | undefined;
}

async function findSharedSpace(shareKey = "") {
  const { rows } = await db.query(
    "select id from share_spaces where key_hash = $1 and revoked_at is null and expires_at > now()",
    [hash(shareKey.trim().toUpperCase())]
  );
  return rows[0]?.id as string | undefined;
}

const createLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 });
const accessLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60 });

// ---------- Routes ----------
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/spaces", createLimiter, async (_req, res) => {
  const shareKey = newShareKey();
  const ownerKey = randomBytes(32).toString("hex");
  await db.query("insert into share_spaces (key_hash, owner_hash) values ($1, $2)", [
    hash(shareKey),
    hash(ownerKey),
  ]);
  res.status(201).json({ shareKey, ownerKey });
});

app.post("/api/files/upload-url", async (req, res) => {
  const spaceId = await findOwnSpace(req.get("x-owner-key"));
  if (!spaceId) return void res.status(401).json({ error: "Not allowed" });

  const { name, type, size } = req.body;
  if (!name || !Number.isInteger(size) || size <= 0 || size > MAX_SIZE)
    return void res.status(400).json({ error: "File is empty or larger than 100 MB" });

  const mime = type || "application/octet-stream";
  const objectKey = `${spaceId}/${randomUUID()}`;
  const { rows } = await db.query(
    "insert into files (share_space_id, object_key, original_name, mime_type, size_bytes) values ($1,$2,$3,$4,$5) returning id",
    [spaceId, objectKey, name, mime, size]
  );
  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket, Key: objectKey, ContentType: mime, ContentLength: size }),
    { expiresIn: 600 }
  );
  res.json({ fileId: rows[0].id, url });
});

app.post("/api/files/complete", async (req, res) => {
  const spaceId = await findOwnSpace(req.get("x-owner-key"));
  if (!spaceId) return void res.status(401).json({ error: "Not allowed" });

  const { rows } = await db.query(
    "select id, object_key from files where id = $1 and share_space_id = $2",
    [req.body.fileId, spaceId]
  );
  if (!rows[0]) return void res.status(404).json({ error: "File not found" });

  const Key = rows[0].object_key;
  const head = await s3.send(new HeadObjectCommand({ Bucket, Key }));
  if ((head.ContentLength ?? 0) > MAX_SIZE) {
    await s3.send(new DeleteObjectCommand({ Bucket, Key, VersionId: head.VersionId }));
    await db.query("delete from files where id = $1", [rows[0].id]);
    return void res.status(400).json({ error: "File too large" });
  }
  await db.query("update files set status = 'active', size_bytes = $1 where id = $2", [
    head.ContentLength,
    rows[0].id,
  ]);
  res.json({ status: "active" });
});

app.get("/api/spaces/files", accessLimiter, async (req, res) => {
  const spaceId = await findSharedSpace(req.get("x-share-key"));
  if (!spaceId) return void res.status(401).json({ error: "Invalid or expired key" });

  const { rows } = await db.query(
    "select id, original_name, size_bytes from files where share_space_id = $1 and status = 'active' order by created_at",
    [spaceId]
  );
  res.json(rows);
});

app.post("/api/files/:id/download-url", accessLimiter, async (req, res) => {
  const spaceId = await findSharedSpace(req.get("x-share-key"));
  if (!spaceId) return void res.status(401).json({ error: "Invalid or expired key" });

  const { rows } = await db.query(
    "update files set downloaded_at = now() where id = $1 and share_space_id = $2 and status = 'active' returning object_key, original_name",
    [req.params.id, spaceId]
  );
  if (!rows[0]) return void res.status(404).json({ error: "File not found" });

  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket,
      Key: rows[0].object_key,
      ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].original_name)}`,
    }),
    { expiresIn: 300 }
  );
  res.json({ url });
});

// ---------- Cleanup ----------
// Deletes files not downloaded within 6 hours, and files in expired or revoked spaces.
async function cleanup() {
  const { rows } = await db.query(
    `select f.id, f.object_key from files f
     join share_spaces s on s.id = f.share_space_id
     where (f.downloaded_at is null and f.created_at < now() - interval '6 hours')
        or s.expires_at < now() or s.revoked_at is not null
     limit 100`
  );
  for (const file of rows) {
    const target = { Bucket, Key: file.object_key as string };
    try {
      const head = await s3.send(new HeadObjectCommand(target));
      await s3.send(new DeleteObjectCommand({ ...target, VersionId: head.VersionId }));
    } catch (e: any) {
      if (e.$metadata?.httpStatusCode !== 404) {
        console.error("Cleanup failed for file", file.id, e.message);
        continue;
      }
    }
    await db.query("delete from files where id = $1", [file.id]);
  }
}

const runCleanup = () => cleanup().catch((e) => console.error("Cleanup error", e.message));
runCleanup();
setInterval(runCleanup, 10 * 60 * 1000);

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`API on port ${port}`));