import {
  anonymousTokenResponseSchema,
  appSchema,
  appTokenResponseSchema,
  createAppSchema,
  findAppsParamsSchema,
  issueAnonymousTokenSchema,
  issueAppTokenSchema,
  paginatedAppSchema,
  publicAppSchema,
  updateAppSchema,
} from "@snipet/shared";
import { appManifestSchema } from "@snipet/shared/core";
import { z } from "zod";

import http from "../http";

import type {
  AnonymousTokenResponse,
  App,
  AppTokenResponse,
  CreateApp,
  FindAppsParams,
  IssueAnonymousToken,
  IssueAppToken,
  Paginated,
  PublicApp,
  UpdateApp,
} from "@snipet/shared";
import type { AppManifest } from "@snipet/shared/core";
import type { ServiceDeleteOptions, ServiceGetOptions, ServicePostOptions, ServicePutOptions } from "../http";

const APP_URL = "/api/apps";

/** The kinds of app that can be created: web, telegram, ... */
const listManifests = async (opts: ServiceGetOptions<AppManifest[]> = {}): Promise<AppManifest[]> =>
  http.get({
    url: `${APP_URL}/manifests`,
    schemas: { response: z.array(appManifestSchema) },
    ...opts,
  });

const list = async (opts: ServiceGetOptions<Paginated<App>, Partial<FindAppsParams>> = {}): Promise<Paginated<App>> =>
  http.get({
    url: APP_URL,
    schemas: {
      response: paginatedAppSchema,
      searchParams: findAppsParamsSchema,
    },
    ...opts,
  });

const findById = async (id: string, opts: ServiceGetOptions<App> = {}): Promise<App> =>
  http.get({
    url: `${APP_URL}/{id}`,
    params: { id },
    schemas: { response: appSchema },
    ...opts,
  });

const create = async (body: CreateApp, opts: ServicePostOptions<CreateApp, App> = {}): Promise<App> =>
  http.post({
    url: APP_URL,
    body,
    schemas: { body: createAppSchema, response: appSchema },
    ...opts,
  });

const update = async (id: string, body: UpdateApp, opts: ServicePutOptions<UpdateApp, void> = {}): Promise<void> =>
  http.put({
    url: `${APP_URL}/{id}`,
    params: { id },
    body,
    schemas: { body: updateAppSchema },
    ...opts,
  });

const remove = async (id: string, opts: ServiceDeleteOptions<void> = {}): Promise<void> =>
  http.delete({
    url: `${APP_URL}/{id}`,
    params: { id },
    ...opts,
  });

/**
 * Issues an end-user token for the API key's app. API key only: no
 * bearer token, and a 401 (bad key) mustn't log the dashboard user out.
 */
const issueToken = async (
  apiKey: string,
  body: IssueAppToken,
  opts: ServicePostOptions<IssueAppToken, AppTokenResponse> = {},
): Promise<AppTokenResponse> =>
  http.post({
    url: `${APP_URL}/issue-token`,
    body,
    headers: { "X-API-Key": apiKey },
    skipAuth: true,
    schemas: { body: issueAppTokenSchema, response: appTokenResponseSchema },
    ...opts,
  });

/** Public info of a public app; the browser's Origin must be allowed. */
const findPublic = async (id: string, opts: ServiceGetOptions<PublicApp> = {}): Promise<PublicApp> =>
  http.get({
    url: `${APP_URL}/{id}/public`,
    params: { id },
    skipAuth: true,
    schemas: { response: publicAppSchema },
    ...opts,
  });

/**
 * Anonymous end-user tokens, from the browser (Origin-checked). No bearer
 * token: a 401 means the refresh token is bad, not the session.
 */
const issueAnonymousToken = async (
  id: string,
  body: IssueAnonymousToken,
  opts: ServicePostOptions<IssueAnonymousToken, AnonymousTokenResponse> = {},
): Promise<AnonymousTokenResponse> =>
  http.post({
    url: `${APP_URL}/{id}/anonymous-token`,
    params: { id },
    body,
    skipAuth: true,
    schemas: { body: issueAnonymousTokenSchema, response: anonymousTokenResponseSchema },
    ...opts,
  });

export const appService = {
  listManifests,
  list,
  findById,
  create,
  update,
  delete: remove,
  issueToken,
  findPublic,
  issueAnonymousToken,
};
