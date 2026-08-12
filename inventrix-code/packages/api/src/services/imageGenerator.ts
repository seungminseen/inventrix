// Product image generation via Amazon Bedrock (Nova Canvas). The generated image
// is uploaded to S3 through ImageStorage instead of the local filesystem (FR-20,
// FR-22). Returns the relative `/images/<key>` URL (FR-23, IC-3).
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import type { AppConfig } from '../config.js';
import type { ImageStorage } from './imageStorage.js';

export interface ImageGenerator {
  generate(productName: string, description: string): Promise<string>;
}

export function createImageGenerator(config: AppConfig, storage: ImageStorage): ImageGenerator {
  const client = new BedrockRuntimeClient({ region: config.bedrockRegion });

  return {
    async generate(productName, description) {
      const prompt = `professional product photography of ${productName}, ${description}, clean white background, studio lighting, high quality, commercial photography`;

      const payload = {
        taskType: 'TEXT_IMAGE',
        textToImageParams: {
          text: prompt,
          negativeText:
            'people, anatomy, hands, low quality, low resolution, low detail, blurry, distorted',
        },
        imageGenerationConfig: {
          numberOfImages: 1,
          quality: 'standard',
          height: 512,
          width: 512,
          cfgScale: 7.0,
        },
      };

      const response = await client.send(
        new InvokeModelCommand({
          modelId: 'amazon.nova-canvas-v1:0',
          contentType: 'application/json',
          accept: 'application/json',
          body: JSON.stringify(payload),
        }),
      );

      const result = JSON.parse(new TextDecoder().decode(response.body));
      const imageBase64 = result.images[0];
      const buffer = Buffer.from(imageBase64, 'base64');

      const slug = productName.replace(/\s+/g, '-').toLowerCase();
      const key = `${Date.now()}-${slug}.png`;
      return storage.upload(key, buffer, 'image/png');
    },
  };
}
