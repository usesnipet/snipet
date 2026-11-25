import { chunkText } from "./document.chunker.js";
import { formatOf, htmlSections, markdownSections, parseDocument, UnreadableDocumentError } from "./document.parser.js";

describe("parseDocument", () => {
  it("picks the format by MIME type, then by extension", () => {
    expect(formatOf("text/markdown; charset=utf-8", "x.bin")).toBe("markdown");
    expect(formatOf(null, "Report.PDF")).toBe("pdf");
    expect(formatOf("application/octet-stream", "notes.md")).toBe("markdown");
    expect(formatOf(null, "image.png")).toBeNull();
  });

  it("refuses formats it can't read", async () => {
    await expect(parseDocument(Buffer.from("x"), "image/png", "a.png")).rejects.toBeInstanceOf(UnreadableDocumentError);
  });

  it("splits markdown at headings, ignoring # inside code fences", () => {
    const sections = markdownSections("intro\n# Setup\nrun it\n```sh\n# not a heading\n```\n## Usage ##\nuse it\n");
    expect(sections.map((s) => [s.heading, s.text.trim()])).toEqual([
      [null, "intro"],
      ["Setup", "run it\n```sh\n# not a heading\n```"],
      ["Usage", "use it"],
    ]);
  });

  it("reads html as text sections, dropping scripts and decoding entities", () => {
    const html =
      "<html><head><title>t</title></head><body><script>x()</script><p>Hi&nbsp;&amp; welcome&#33;</p>" +
      "<h2>Pre<b>ços</b></h2><ul><li>um</li><li>dois</li></ul></body></html>";
    expect(htmlSections(html).map((s) => [s.heading, s.text.replace(/\s+/g, " ").trim()])).toEqual([
      [null, "Hi & welcome!"],
      ["Preços", "um dois"],
    ]);
  });
});

describe("chunkText", () => {
  const options = { size: 100, overlap: 20 };

  it("keeps a short text whole", () => {
    expect(chunkText("one paragraph\n\ntwo", options)).toEqual(["one paragraph\n\ntwo"]);
  });

  it("chunks at paragraphs, never past the size, repeating the overlap and losing no words", () => {
    const paragraphs = Array.from({ length: 12 }, (_, i) => `paragraph ${i} ${"word ".repeat(6).trim()}`);
    const chunks = chunkText(paragraphs.join("\n\n"), options);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(100);
    for (const paragraph of paragraphs) expect(chunks.some((c) => c.includes(paragraph))).toBe(true);
    // Each chunk after the first starts with the end of the one before.
    for (let i = 1; i < chunks.length; i++) {
      const head = chunks[i].split("\n\n")[0];
      expect(chunks[i - 1].endsWith(head)).toBe(true);
    }
  });

  it("cuts a paragraph longer than a chunk at spaces", () => {
    const long = Array.from({ length: 60 }, (_, i) => `w${i}`).join(" ");
    const chunks = chunkText(long, options);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(100);
    const words = new Set(chunks.flatMap((c) => c.split(/\s+/)));
    for (let i = 0; i < 60; i++) expect(words.has(`w${i}`)).toBe(true);
  });
});
