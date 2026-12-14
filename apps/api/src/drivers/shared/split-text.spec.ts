import { splitText } from "./split-text.js";

describe("splitText", () => {
  it("keeps short text whole", () => {
    expect(splitText("  hello  ", 10)).toEqual(["hello"]);
  });

  it("cuts at paragraph, line, then space, before the limit", () => {
    expect(splitText("aaaa\n\nbbbb cccc", 10)).toEqual(["aaaa", "bbbb cccc"]);
    expect(splitText("aaaa bbbb cccc", 10)).toEqual(["aaaa bbbb", "cccc"]);
  });

  it("cuts a word longer than the limit where it reaches it", () => {
    expect(splitText("abcdefghijkl", 5)).toEqual(["abcde", "fghij", "kl"]);
  });
});
