import { extractChunks, UnreadableDocumentError } from "./document.extractor.js";

describe("extractChunks", () => {
  it("merges small sections under their shared heading, keeping the subheadings in the text", async () => {
    const markdown = "# Guide\n\n## Setup\n\nrun it\n\n## Use\n\ncall it";
    const chunks = await extractChunks(Buffer.from(markdown), "text/markdown", "g.md");
    expect(chunks).toHaveLength(1);
    expect(chunks[0].heading).toBe("Guide");
    expect(chunks[0].content).toContain("## Setup");
    expect(chunks[0].content).toContain("call it");
  });

  it("cuts a long text into chunks of at most `size` characters", async () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => `paragraph ${i} ${"word ".repeat(30)}`);
    const chunks = await extractChunks(Buffer.from(paragraphs.join("\n\n")), "text/plain", "notes.txt", {
      size: 500,
      overlap: 50,
    });
    expect(chunks.length).toBeGreaterThan(1);
    expect(Math.max(...chunks.map((chunk) => chunk.content.length))).toBeLessThanOrEqual(500);
  });

  it("fails a file no retry can read as unreadable", async () => {
    await expect(extractChunks(Buffer.from("not a pdf"), "application/pdf", "x.pdf")).rejects.toThrow(
      UnreadableDocumentError,
    );
    await expect(extractChunks(Buffer.from([0, 1, 2, 3, 250]), null, "blob")).rejects.toThrow(UnreadableDocumentError);
  });
});
