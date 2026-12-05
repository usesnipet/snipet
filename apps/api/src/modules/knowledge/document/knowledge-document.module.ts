import { StorageModule } from "#src/infra/storage/storage.module.js";
import { Module } from "@nestjs/common";

import { KnowledgeDocumentService } from "./knowledge-document.service.js";

/** A source's documents; their indexing is in the worker part. */
@Module({
  imports: [StorageModule],
  providers: [KnowledgeDocumentService],
  exports: [KnowledgeDocumentService],
})
export class KnowledgeDocumentModule {}
