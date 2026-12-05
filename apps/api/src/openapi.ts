// Writes the generated OpenAPI document for @hs/api-client (Rounds 4 and 14).
//
// Nest DTOs and controllers are the source of truth. The document must be
// regenerated with TypeScript decorator metadata enabled, which tsx/esbuild does
// not emit, so the supported command is:
//
//   pnpm build && node apps/api/dist/apps/api/src/openapi.js
//
// The output path is resolved from the repository root (the directory that
// contains pnpm-workspace.yaml), so it does not depend on the working directory
// or on the compiled file's depth in dist.
import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

function findRepositoryRoot(start: string): string {
  let current = start;
  for (;;) {
    if (existsSync(join(current, 'pnpm-workspace.yaml'))) return current;
    const parent = dirname(current);
    if (parent === current) {
      throw new Error('Could not find pnpm-workspace.yaml above the current directory.');
    }
    current = parent;
  }
}

async function main(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  const config = new DocumentBuilder()
    .setTitle('Home Services API')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, config);
  const outputDirectory = join(findRepositoryRoot(process.cwd()), 'packages/api-client/openapi');
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(join(outputDirectory, 'openapi.json'), `${JSON.stringify(doc, null, 2)}\n`);
  await app.close();
  console.log('wrote packages/api-client/openapi/openapi.json');
}

await main();
