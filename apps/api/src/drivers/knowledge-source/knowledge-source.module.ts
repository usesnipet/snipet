import { KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry } from "#src/core/knowledge/source.registry.js";
import { loadManifests } from "#src/infra/manifest/load-manifest.js";
import { Storage } from "#src/infra/storage/storage.js";
import { StorageModule } from "#src/infra/storage/storage.module.js";
import { Logger, Module } from "@nestjs/common";
import { knowledgeSourceManifestSchema } from "@snipet/shared/core";
import { resolve } from "node:path";

import { S3HealthCheckDriver } from "../shared/s3/s3.health.js";

import { S3SourceDriver } from "./providers/s3/s3.source.js";
import { UploadSourceDriver } from "./providers/upload/upload.source.js";

@Module({
  imports: [StorageModule],
  providers: [
    {
      provide: KnowledgeSourceDriverRegistry,
      useFactory: (storage: Storage) =>
        new KnowledgeSourceDriverRegistry({
          source: [new UploadSourceDriver(storage), new S3SourceDriver()],
          healthCheck: [new S3HealthCheckDriver()],
        }),
      inject: [Storage],
    },
    {
      provide: KnowledgeSourceManifestRegistry,
      useFactory: async (driverRegistry: KnowledgeSourceDriverRegistry) => {
        const registry = new KnowledgeSourceManifestRegistry(
          "knowledge source",
          loadManifests([resolve(import.meta.dirname, "./manifests")]),
          knowledgeSourceManifestSchema,
          driverRegistry,
          new Logger("KnowledgeSourceManifestRegistry"),
        );
        await registry.init();
        return registry;
      },
      inject: [KnowledgeSourceDriverRegistry],
    },
  ],
  exports: [KnowledgeSourceDriverRegistry, KnowledgeSourceManifestRegistry],
})
export class KnowledgeSourceDriversModule {}
