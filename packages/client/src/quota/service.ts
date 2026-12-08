import http from "../http";
import { quotaSchema } from "@snipet/shared";

import type { Quota } from "@snipet/shared";
import type { ServiceGetOptions } from "../http";

const QUOTA_URL = "/api/quota";

/** The workspace's plan, its limits and its usage. */
export const getQuota = async (opts?: ServiceGetOptions<Quota>) => {
  return http.get({
    url: QUOTA_URL,
    schemas: {
      response: quotaSchema,
    },
    ...opts,
  });
};
