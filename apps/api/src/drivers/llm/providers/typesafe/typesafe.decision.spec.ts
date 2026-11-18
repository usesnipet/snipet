import { createServer } from "node:http";

import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { LLMDecisionRequest } from "@snipet/shared/core";

// env is read on import: let the driver reach the loopback test server.
process.env.OUTBOUND_ALLOWLIST = "127.0.0.2";
const { TypeSafeDecisionDriver } = await import("./typesafe.decision.js");
const { LLMErrorCode } = await import("#src/core/llm/errors.js");
const { LLMDecisionType } = await import("@snipet/shared/core");

/** Serves one handler on 127.0.0.2 and returns its /v1/systemone url. */
async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<[Server, string]> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.2", resolve));
  return [server, `http://127.0.0.2:${(server.address() as AddressInfo).port}/v1/systemone`];
}

describe("TypeSafeDecisionDriver", () => {
  const driver = new TypeSafeDecisionDriver();
  let server: Server | undefined;
  afterEach(() => server?.close());

  it("posts the System One body and maps usage", async () => {
    let received: unknown;
    let url: string;
    [server, url] = await serve((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        received = { auth: req.headers.authorization, body: JSON.parse(body) as unknown };
        res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            model: "jev-1.14.0",
            answers: { urgent: { type: "noul", noul: 0.99 }, odd: { type: "refusal" } },
            usage: { input_tokens: 12, output_tokens: 3 },
          }),
        );
      });
    });
    const questions: LLMDecisionRequest["questions"] = {
      urgent: { type: LLMDecisionType.NOUL, instructions: "Is it urgent?" },
    };

    const response = await driver.decide(
      { model: "jev-latest", state: "help, prod is down", questions },
      driver.validateOptions({ url, headers: { Authorization: "Bearer k" } }),
    );

    expect(received).toEqual({
      auth: "Bearer k",
      body: { model: "jev-latest", state: "help, prod is down", questions },
    });
    expect(response).toEqual({
      model: "jev-1.14.0",
      answers: { urgent: { type: "noul", noul: 0.99 }, odd: { type: "refusal" } },
      usage: { inputTokens: 12, outputTokens: 3, cachedInputTokens: undefined },
    });
  });

  it.each([
    [429, LLMErrorCode.RATE_LIMIT],
    [401, LLMErrorCode.AUTH],
    [422, LLMErrorCode.BAD_REQUEST],
  ])("maps HTTP %i to %s", async (status, code) => {
    let url: string;
    [server, url] = await serve((_req, res) => res.writeHead(status).end('{"detail":"x"}'));
    await expect(
      driver.decide({ model: "m", state: "s", questions: {} }, driver.validateOptions({ url })),
    ).rejects.toMatchObject({ code });
  });
});
