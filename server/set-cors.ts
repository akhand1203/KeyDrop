import "dotenv/config";
import { S3Client, PutBucketCorsCommand } from "@aws-sdk/client-s3";

const { B2_ENDPOINT, B2_REGION, B2_BUCKET, B2_ADMIN_ID, B2_ADMIN_KEY } = process.env;

if (!B2_ADMIN_ID || !B2_ADMIN_KEY) {
  throw new Error("Add B2_ADMIN_ID and B2_ADMIN_KEY to server/.env first");
}

const s3 = new S3Client({
  endpoint: B2_ENDPOINT,
  region: B2_REGION,
  credentials: { accessKeyId: B2_ADMIN_ID, secretAccessKey: B2_ADMIN_KEY },
  requestChecksumCalculation: "WHEN_REQUIRED",
});

s3.send(
  new PutBucketCorsCommand({
    Bucket: B2_BUCKET,
    CORSConfiguration: {
      CORSRules: [
        {
          AllowedOrigins: ["http://localhost:3000", "https://key-drop-roan.vercel.app"],
          AllowedMethods: ["PUT", "GET", "HEAD"],
          AllowedHeaders: ["*"],
          MaxAgeSeconds: 3600,
        },
      ],
    },
  })
)
  .then(() => console.log("CORS set"))
  .catch((e) => console.error("Failed:", e.name, "-", e.message));