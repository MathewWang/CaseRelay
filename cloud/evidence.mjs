import { S3Client } from "@aws-sdk/client-s3";
export const s3 = new S3Client({});
export const Bucket = process.env.BUCKET;
export const evidenceKey = (id, n) => "evidence/" + id + "/" + n + ".png";
