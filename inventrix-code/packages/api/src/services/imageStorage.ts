// S3-backed image storage (FR-20, FR-21). Replaces the previous local-filesystem
// write so instances stay stateless (NFR-REL-5). Returns the relative image URL
// per the IC-3 contract (`/images/<key>`), letting CloudFront map `/images/*` to
// the image bucket (FR-23).
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import type { AppConfig } from '../config.js';
import { AppError } from '../errors.js';

export interface ImageStorage {
  /** Upload image bytes under `key`; returns the relative URL `/images/<key>`. */
  upload(key: string, body: Buffer, contentType: string): Promise<string>;
}

export function createImageStorage(config: AppConfig): ImageStorage {
  const { bucketName, region } = config.s3;
  const client = bucketName && region ? new S3Client({ region }) : undefined;

  return {
    async upload(key, body, contentType) {
      if (!client || !bucketName) {
        throw new AppError(500, 'Image storage is not configured (S3_BUCKET_NAME / S3_REGION)');
      }
      await client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
      return `/images/${key}`;
    },
  };
}
