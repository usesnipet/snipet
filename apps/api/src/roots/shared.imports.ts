import { env } from "#src/env.js";
import { CacheModule } from "#src/infra/cache/index.js";
import { dataSourceOptions } from "#src/infra/database/data-source.js";
import { ScheduleModule } from "@nestjs/schedule";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ContextModule, ensureDatabase } from "@snipet/server-common";
import { randomUUID } from "node:crypto";

import { AppContext } from "../common/context/app-context.js";

/**
 * The infrastructure every root runs on. The scheduler is in all of them: a process's
 * own refreshes (model prices) are crons too, so jobs that write shared state
 * belong to providers only the worker root imports.
 */
export const sharedImports = [
  ScheduleModule.forRoot(),
  ContextModule.forRoot({ create: () => AppContext.create(randomUUID()) }),
  TypeOrmModule.forRootAsync({
    useFactory: async () => {
      await ensureDatabase(env.DATABASE_URL);
      return { ...dataSourceOptions(env.DATABASE_URL), migrationsRun: env.DB_AUTO_MIGRATE };
    },
  }),
  CacheModule.register(),
];
