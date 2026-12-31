import { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import "dotenv/config";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { Pool } from "pg";
import { createHmac, randomBytes, randomInt } from "crypto";

const app = express();
app.use(cors({ origin: "http://localhost:3000" }));
app.use(express.json());

const db = new Pool({ connectionString: process.env.DATABASE_URL });
const secret = process.env.KEY_SECRET;
if (!secret) throw new Error("KEY_SECRET is missing");

const hash = (value: string) =>
  createHmac("sha256", secret).update(value).digest("hex");

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newShareKey = () =>
  Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)])
    .join("")
    .match(/.{4}/g)!
    .join("-");

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 });

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/spaces", limiter, async (_req, res) => {
  const shareKey = newShareKey();
  const ownerKey = randomBytes(32).toString("hex");
  await db.query(
    "insert into share_spaces (key_hash, owner_hash) values ($1, $2)",
    [hash(shareKey), hash(ownerKey)]
  );
  res.status(201).json({ shareKey, ownerKey });
});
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
const MAX_SIZE = 100 * 1024 * 1024; // 100 MB per file for now

async function findOwnSpace(ownerKey = "") {
  const { rows } = await db.query(
    "select id from share_spaces where owner_hash = $1 and revoked_at is null and expires_at > now()",
    [hash(ownerKey)]
  );
  return rows[0]?.id as string | undefined;
}

app.post("/api/files/upload-url", async (req, res) => {
  const spaceId = await findOwnSpace(req.get("x-owner-key"));
  if (!spaceId) return void res.status(401).json({ error: "Not allowed" });

  const { name, type, size } = req.body;
  if (!name || !Number.isInteger(size) || size <= 0 || size > MAX_SIZE)
    return void res.status(400).json({ error: "Invalid file" });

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
    await s3.send(new DeleteObjectCommand({ Bucket, Key }));
    return void res.status(400).json({ error: "File too large" });
  }
  await db.query("update files set status = 'active', size_bytes = $1 where id = $2", [
    head.ContentLength,
    rows[0].id,
  ]);
  res.json({ status: "active" });
});
app.listen(4000, () => console.log("API on http://localhost:4000"));