import type { ServiceGetOptions } from "../http";
import { useQuery } from "@tanstack/react-query";

import { getQuota } from "./service";

import type { UseQueryResult } from "@tanstack/react-query";
import type { Quota } from "@snipet/shared";

/** The session's workspace quota; `enabled` false skips it, e.g. on another workspace's page. */
export const useGetQuota = (enabled = true, opts?: ServiceGetOptions<Quota>): UseQueryResult<Quota> => {
  return useQuery({
    queryKey: ["quota"],
    queryFn: () => getQuota(opts),
    enabled,
  });
};
