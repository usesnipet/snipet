import { LLMMessagePartType, LLMRole } from "@snipet/shared/core";

import { ToolRunner } from "./tool.runner.js";
import { pickTools, rankTools, searchToolOf, TOOL_LIMIT } from "./tool.search.js";

import type { Agent } from "@snipet/shared";
import type { LLMMessage } from "@snipet/shared/core";
import type { PluginTool } from "./tool.runner.js";

/** A tool of plugin "P" described by `description`. */
const pluginTool = (name: string, description = ""): PluginTool => ({
  tool: { name, description, inputSchema: { type: "object" } },
  source: { id: "p", name: "P" },
  execute: () => Promise.resolve({ content: name, isError: false }),
});

const agent = { name: "Helper", description: "" } as Agent;
const userSays = (text: string): LLMMessage => ({
  role: LLMRole.USER,
  parts: [{ type: LLMMessagePartType.TEXT, text }],
});

/** TOOL_LIMIT unrelated tools, so any more pushes the pick past it. */
const filler = Array.from({ length: TOOL_LIMIT }, (_, i) => pluginTool(`filler_${i}`, "does nothing useful"));

describe("rankTools", () => {
  it("ranks by name and description words, leaving out tools matching none", () => {
    const tools = [
      pluginTool("sendEmail", "Send an email message"),
      pluginTool("create_invoice", "Create an invoice for a customer"),
      pluginTool("list_files", "List the files"),
    ];
    expect(rankTools(tools, "criar invoice do customer", 5).map((t) => t.tool.name)).toEqual(["create_invoice"]);
    expect(rankTools(tools, "send email", 5).map((t) => t.tool.name)).toEqual(["sendEmail"]);
    expect(rankTools(tools, "", 5)).toEqual([]);
  });
});

describe("pickTools", () => {
  it("offers every tool up to TOOL_LIMIT", () => {
    expect(pickTools(filler, agent, [userSays("hi")])).toEqual({ offered: filler, hidden: [] });
  });

  it("past TOOL_LIMIT, offers the ones the messages match and the ones the history called", () => {
    const invoice = pluginTool("create_invoice", "Create an invoice");
    const weather = pluginTool("get.weather", "Weather forecast");
    const history: LLMMessage[] = [
      {
        role: LLMRole.ASSISTANT,
        parts: [{ type: LLMMessagePartType.TOOL_CALL, id: "c", name: "get_weather", arguments: {} }],
      },
      userSays("make an invoice"),
    ];
    const { offered, hidden } = pickTools([...filler, invoice, weather], agent, history);
    expect(offered).toEqual([weather, invoice]);
    expect(hidden).toHaveLength(TOOL_LIMIT);
  });
});

describe("searchToolOf", () => {
  it("adds the tools found to the runner once, keeping the names it gave", async () => {
    const hidden = [pluginTool("create_invoice", "Create an invoice"), pluginTool("send_email", "Send an email")];
    const runner = new ToolRunner([pluginTool("create_invoice", "another plugin's")]);
    const search = searchToolOf(hidden, runner);
    const before = runner.tools;

    await expect(search.execute({ query: "invoice" })).resolves.toEqual({
      content: "added:\n- create_invoice_2: [P] Create an invoice",
      isError: false,
    });
    expect(runner.tools.map((t) => t.name)).toEqual(["create_invoice", "create_invoice_2"]);
    expect(before).toHaveLength(1);
    await expect(search.execute({ query: "invoice" })).resolves.toMatchObject({ content: "no more tools found" });
  });
});
