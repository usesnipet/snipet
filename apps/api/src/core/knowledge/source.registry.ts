import { DriverRegistry } from "#src/core/manifest/driver.registry.js";
import { ManifestRegistry } from "#src/core/manifest/manifest.registry.js";

import { KnowledgeSourceDrivers } from "./source.driver.js";

import type { KnowledgeSourceManifest } from "@snipet/shared/core";

/** Knowledge source drivers by key; a named subclass so Nest can inject it by class. */
export class KnowledgeSourceDriverRegistry extends DriverRegistry<KnowledgeSourceDrivers> {}

/** Knowledge source manifests loaded at startup; a named subclass so Nest can inject it by class. */
export class KnowledgeSourceManifestRegistry extends ManifestRegistry<
  KnowledgeSourceManifest,
  KnowledgeSourceDrivers
> {}
