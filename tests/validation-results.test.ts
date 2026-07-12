import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import manifest from "../results/validation/manifest.json";

const forbidden = [
  /[a-z0-9.-]+\.(?:cfdata\.org|cloudflareaccess\.com)/i,
  /opencode\.cloudflare\.dev/i,
  /\bBearer\s+[A-Za-z0-9._-]{12,}/i,
  /sk-[A-Za-z0-9_-]{20,}/,
  /\/Users\/[A-Za-z0-9._-]+/,
  /\bjcoeyman\b/i,
];

test("validation-failure artifacts match the deterministic manifest", async () => {
  expect(manifest.artifacts).toHaveLength(7);
  expect(manifest.conclusion).toContain("No real-trajectory probe passed");
  for (const entry of manifest.artifacts) {
    const path = `results/validation/${entry.file}`;
    const bytes = await Bun.file(path).arrayBuffer();
    expect(bytes.byteLength).toBe(entry.bytes);
    expect(createHash("sha256").update(Buffer.from(bytes)).digest("hex")).toBe(
      entry.sha256,
    );
    expect(entry.reason).not.toContain("Unclassified");
    const text = new TextDecoder().decode(bytes);
    for (const pattern of forbidden) expect(text).not.toMatch(pattern);
  }
});
