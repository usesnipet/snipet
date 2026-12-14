import { DriverRegistry } from "#src/core/manifest/driver.registry.js";
import { ManifestRegistry } from "#src/core/manifest/manifest.registry.js";

import type { AppManifest } from "@snipet/shared/core";
import type { AppDrivers } from "./driver.js";

/** App drivers by key; a named subclass so Nest can inject it by class. */
export class AppDriverRegistry extends DriverRegistry<AppDrivers> {}

/** App manifests loaded at startup; a named subclass so Nest can inject it by class. */
export class AppManifestRegistry extends ManifestRegistry<AppManifest, AppDrivers> {}
