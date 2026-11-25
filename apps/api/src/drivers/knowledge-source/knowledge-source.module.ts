import { KnowledgeSourceDriverRegistry } from "#src/core/knowledge/source.driver.js";
import { Storage } from "#src/infra/storage/storage.js";
import { StorageModule } from "#src/infra/storage/storage.module.js";
import { Module } from "@nestjs/common";

import { UploadSourceDriver } from "./providers/upload/upload.source.js";

@Module({
  imports: [StorageModule],
  providers: [
    {
      provide: KnowledgeSourceDriverRegistry,
      useFactory: (storage: Storage) =>
        new KnowledgeSourceDriverRegistry({ source: [new UploadSourceDriver(storage)] }),
      inject: [Storage],
    },
  ],
  exports: [KnowledgeSourceDriverRegistry],
})
export class KnowledgeSourceModule {}
