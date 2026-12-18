import { Logger } from "@nestjs/common";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import { DbErrorFilter } from "@snipet/server-common";
import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { CoreErrorFilter } from "./common/filter/core-error.filter.js";
import { env } from "./env.js";
import { AllModule } from "./roots/all.module.js";
import { ApiModule } from "./roots/api.module.js";
import { GatewayModule } from "./roots/gateway.module.js";
import { WorkerModule } from "./roots/worker.module.js";

import type { Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { ChildProcess } from "node:child_process";
import type { NextFunction, Request, Response } from "express";

const logger = new Logger("Main");

/** The worker root: no HTTP server. */
async function startWorker() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  logger.log("Worker started");
}

/** The gateway root: chat platforms' connections, no HTTP server. */
async function startGateway() {
  const app = await NestFactory.createApplicationContext(GatewayModule);
  app.enableShutdownHooks();
  logger.log("Gateway started");
}

/** A root with the HTTP API (ApiModule or AllModule), with the web app's files when they are built. */
async function startApi(root: Type) {
  const webDir = env.WEB_DIR;
  const app = await NestFactory.create<NestExpressApplication>(root);
  app.setGlobalPrefix("api");
  if (env.TRUST_PROXY !== undefined) app.set("trust proxy", env.TRUST_PROXY);
  if (env.CORS_ORIGINS) app.enableCors({ origin: env.CORS_ORIGINS });
  if (existsSync(join(webDir, "index.html"))) {
    app.useStaticAssets(join(webDir, "assets"), {
      prefix: "/assets",
      immutable: true,
      maxAge: "1y",
      fallthrough: false,
    });
    app.useStaticAssets(webDir, { index: false });
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET" || req.path.startsWith("/api/") || req.path === "/api") return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(join(webDir, "index.html"));
    });
  }
  const { httpAdapter } = app.get(HttpAdapterHost);
  app.useGlobalFilters(new DbErrorFilter(httpAdapter), new CoreErrorFilter(httpAdapter));
  await app.listen(env.PORT);
  logger.log(`App listening on port ${env.PORT}`);
  return app;
}

/**
 * ROLE=all: the API and the gateway in this process, and the worker in a child process, so heavy indexing never blocks
 * the API's event loop. Either one dying takes the other down, for the
 * supervisor to restart both.
 */
async function startAll() {
  const worker: ChildProcess = fork(process.argv[1], process.argv.slice(2), {
    env: { ...process.env, ROLE: "worker" },
  });
  const workerExit = once(worker, "exit");
  let isStopping = false;
  worker.on("exit", (code) => {
    if (isStopping) return;
    logger.error(`worker exited with code ${code}`);
    process.exit(code || 1);
  });
  const app = await startApi(AllModule).catch((error: unknown) => {
    worker.kill("SIGTERM");
    throw error;
  });
  // SIGINT from a terminal already reaches the child through its process group; SIGTERM (docker stop) only reaches us.
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      isStopping = true;
      logger.log(`received ${signal}, shutting down`);
      if (signal === "SIGTERM") worker.kill(signal);
      // The worker finishes its round before exiting; wait for it, or the container stops it mid-round.
      void Promise.all([app.close(), workerExit]).then(() => process.exit(0));
    });
  }
}

async function bootstrap() {
  if (env.ROLE === "worker") return startWorker();
  if (env.ROLE === "gateway") return startGateway();
  if (env.ROLE === "api") return (await startApi(ApiModule)).enableShutdownHooks();
  return startAll();
}

void bootstrap();
