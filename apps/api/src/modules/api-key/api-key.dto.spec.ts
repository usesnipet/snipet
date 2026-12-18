import { findApiKeysSchema } from "./api-key.dto.js";

describe("findApiKeysSchema", () => {
  it("never loads the app, whose config holds the bot token in plain text", () => {
    const query = findApiKeysSchema.parse({ includeApp: "true" });

    expect(query).not.toHaveProperty("relations");
    expect(query).not.toHaveProperty("includeApp");
  });
});
