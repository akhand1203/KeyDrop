import "dotenv/config";
import { S3Client, PutBucketCorsCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({
  endpoint: process.env.B2_ENDPOINT,
  region: process.env.B2_REGION,
  credentials: {
    accessKeyId: process.env.B2_ADMIN_ID!,
    secretAccessKey: process.env.B2_ADMIN_KEY!,
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
});

s3.send(new PutBucketCorsCommand({
  Bucket: process.env.B2_BUCKET,
  CORSConfiguration: {
    CORSRules: [{
      AllowedOrigins: ["http://localhost:3000"],
      AllowedMethods: ["PUT", "GET", "HEAD"],
      AllowedHeaders: ["*"],
      MaxAgeSeconds: 3600,
    }],
  },
})).then(() => console.log("CORS set"));