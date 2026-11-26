import { Module } from "@nestjs/common";

import { KnowledgeModule } from "../knowledge.module.js";

import { KnowledgeIngestionWorker } from "./knowledge-ingestion.worker.js";

/** The knowledge jobs: the ingestion loop and the sync and cleanup crons. Only the worker root imports it. */
@Module({
  imports: [KnowledgeModule],
  providers: [KnowledgeIngestionWorker],
})
export class KnowledgeWorkerModule {}
