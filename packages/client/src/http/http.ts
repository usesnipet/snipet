import { z, ZodType } from "zod";

import { getHttpConfig } from "./config";
import { handleApiError, parseZodErrors } from "./errors";
import { applyPathParams, applySearchParams } from "./utils";

export type ApiMethod = "GET" | "POST" | "PUT" | "DELETE";
export type SearchParamsRecord = Record<
  string,
  string | number | boolean | Date | string[] | number[] | boolean[] | undefined | null
>;

export type PathParamsRecord = Record<string, string | number | boolean>;

export type ApiRequestOptions<
  TBody = unknown,
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
> = {
  retry?: boolean;
  skipAuth?: boolean;
  method: ApiMethod;
  url: string;
  body?: TBody;
  headers?: THeaders;
  params?: TPathParams;
  searchParams?: TSearchParams;
  schemas?: {
    body?: ZodType<TBody>;
    response?: ZodType<TResponse>;
    searchParams?: ZodType<TSearchParams>;
    pathParams?: ZodType<TPathParams>;
    headers?: ZodType<THeaders>;
  };
};

export async function httpx<
  TResponse = unknown,
  TBody = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
>(options: ApiRequestOptions<TBody, TResponse, TSearchParams, TPathParams, THeaders>): Promise<TResponse> {
  const { url, method, schemas, retry, skipAuth } = options;
  let { body, headers, params, searchParams } = options;
  const pathUrl = params ? applyPathParams(url, params as PathParamsRecord) : url;

  try {
    if (schemas?.pathParams && params) params = schemas.pathParams.parse(params);
    if (schemas?.searchParams && searchParams) searchParams = schemas.searchParams.parse(searchParams);
    if (schemas?.headers && headers) headers = schemas.headers.parse(headers as Record<string, string>);
    if (schemas?.body) body = schemas.body.parse(body);
  } catch (error) {
    if (error instanceof z.ZodError) throw parseZodErrors(error);
    throw error;
  }

  const requestUrl = searchParams ? applySearchParams(pathUrl, searchParams as SearchParamsRecord) : pathUrl;

  const { baseUrl = "", getAccessToken, refreshToken, onUnauthorized } = getHttpConfig();
  const accessToken = skipAuth ? undefined : getAccessToken?.();

  // FormData goes as is: the browser sets the multipart Content-Type with its boundary.
  const isFormData = body instanceof FormData;
  const response = await fetch(baseUrl + requestUrl, {
    method,
    body: isFormData ? (body as FormData) : body !== undefined ? JSON.stringify(body) : undefined,
    headers: {
      ...(body !== undefined && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401 && !skipAuth) {
      if (!retry) {
        if (await refreshToken?.()) return httpx({ ...options, retry: true });
      } else {
        onUnauthorized?.();
      }
    }
    await handleApiError(response);
  }

  if (response.status === 204) {
    return undefined as TResponse;
  }

  const json = await response.json();
  if (schemas?.response) {
    const parsed = schemas.response.safeParse(json);

    if (parsed.success) return parsed.data;
    throw parseZodErrors(parsed.error, "Invalid response");
  }
  return json as TResponse;
}

export type HttpGetOptions<
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
> = Omit<ApiRequestOptions<undefined, TResponse, TSearchParams, TPathParams, THeaders>, "method" | "body">;
export function httpGet<
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
>(options: HttpGetOptions<TResponse, TSearchParams, TPathParams, THeaders>): Promise<TResponse> {
  return httpx<TResponse, undefined, TSearchParams, TPathParams, THeaders>({ ...options, method: "GET" });
}

export type HttpPostOptions<
  TBody = unknown,
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
> = Omit<ApiRequestOptions<TBody, TResponse, TSearchParams, TPathParams, THeaders>, "method">;
export function httpPost<
  TResponse = unknown,
  TBody = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
>(options: HttpPostOptions<TBody, TResponse, TSearchParams, TPathParams, THeaders>): Promise<TResponse> {
  return httpx<TResponse, TBody, TSearchParams, TPathParams, THeaders>({ ...options, method: "POST" });
}

export type HttpPutOptions<
  TBody = unknown,
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
> = Omit<ApiRequestOptions<TBody, TResponse, TSearchParams, TPathParams, THeaders>, "method">;
export function httpPut<
  TResponse = unknown,
  TBody = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
>(options: HttpPutOptions<TBody, TResponse, TSearchParams, TPathParams, THeaders>): Promise<TResponse> {
  return httpx<TResponse, TBody, TSearchParams, TPathParams, THeaders>({ ...options, method: "PUT" });
}

export type HttpDeleteOptions<
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
> = Omit<ApiRequestOptions<undefined, TResponse, TSearchParams, TPathParams, THeaders>, "method" | "body">;
export function httpDelete<
  TResponse = unknown,
  TSearchParams = SearchParamsRecord,
  TPathParams = PathParamsRecord,
  THeaders = Record<string, string>,
>(options: HttpDeleteOptions<TResponse, TSearchParams, TPathParams, THeaders>): Promise<TResponse> {
  return httpx<TResponse, undefined, TSearchParams, TPathParams, THeaders>({ ...options, method: "DELETE" });
}

export class HttpClient {
  private readonly defaultHeaders: Record<string, string>;

  constructor(defaultHeaders: Record<string, string> = {}) {
    this.defaultHeaders = defaultHeaders;
  }

  get = <
    T = unknown,
    TSearchParams = SearchParamsRecord,
    TPathParams = PathParamsRecord,
    THeaders = Record<string, string>,
  >(
    options: HttpGetOptions<T, TSearchParams, TPathParams, THeaders>,
  ) =>
    httpGet<T, TSearchParams, TPathParams, THeaders>({
      ...options,
      headers: { ...this.defaultHeaders, ...(options.headers as Record<string, string> | undefined) } as THeaders,
    });
  post = <
    T = unknown,
    B = unknown,
    TSearchParams = SearchParamsRecord,
    TPathParams = PathParamsRecord,
    THeaders = Record<string, string>,
  >(
    options: HttpPostOptions<B, T, TSearchParams, TPathParams, THeaders>,
  ) =>
    httpPost<T, B, TSearchParams, TPathParams, THeaders>({
      ...options,
      headers: { ...this.defaultHeaders, ...(options.headers as Record<string, string> | undefined) } as THeaders,
    });
  put = <
    T = unknown,
    B = unknown,
    TSearchParams = SearchParamsRecord,
    TPathParams = PathParamsRecord,
    THeaders = Record<string, string>,
  >(
    options: HttpPutOptions<B, T, TSearchParams, TPathParams, THeaders>,
  ) =>
    httpPut<T, B, TSearchParams, TPathParams, THeaders>({
      ...options,
      headers: { ...this.defaultHeaders, ...(options.headers as Record<string, string> | undefined) } as THeaders,
    });
  delete = <
    T = unknown,
    TSearchParams = SearchParamsRecord,
    TPathParams = PathParamsRecord,
    THeaders = Record<string, string>,
  >(
    options: HttpDeleteOptions<T, TSearchParams, TPathParams, THeaders>,
  ) =>
    httpDelete<T, TSearchParams, TPathParams, THeaders>({
      ...options,
      headers: { ...this.defaultHeaders, ...(options.headers as Record<string, string> | undefined) } as THeaders,
    });

  withHeaders(headers: Record<string, string>): HttpClient {
    return new HttpClient({ ...this.defaultHeaders, ...headers });
  }
}
