#!/usr/bin/env bun
// Strict leak scanner for derived real-trajectory fixtures (receipt-15 step 4).
//
// Independent of the sanitizer: re-scans the OUTPUT fixture for anything that
// should never survive. Exit 1 on ANY hit. Run before trusting a fixture and
// as a committed test over fixtures/real/.

import { readFileSync } from "node:fs";

interface LeakRule {
  name: string;
  re: RegExp;
  // allow a small allowlist of benign matches (e.g. redaction placeholders)
  allow?: RegExp;
}

const RULES: LeakRule[] = [
  { name: "jwt", re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./g },
  { name: "openai-key", re: /sk-[A-Za-z0-9_-]{20,}/g },
  { name: "gh-token", re: /gh[pousr]_[A-Za-z0-9]{20,}/g },
  { name: "aws-key", re: /AKIA[0-9A-Z]{16}/g },
  { name: "bearer", re: /\bBearer\s+[A-Za-z0-9._-]{16,}/g },
  {
    name: "email",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    allow: /<EMAIL>/,
  },
  {
    name: "cf-internal-host",
    re: /[a-z0-9.-]+\.(?:cfdata\.org|cloudflareaccess\.com)/gi,
  },
  {
    name: "home-path",
    re: /\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+/g,
  },
  {
    name: "mac-tmp",
    re: /\/(?:private\/)?var\/folders\/[A-Za-z0-9._/+-]+/g,
    allow: /<TMP>/,
  },
  { name: "ipv4", re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, allow: /<IP>/ },
  // employee username heuristics (the known local username must not appear)
  { name: "local-username", re: /\bjcoeyman\b/gi },
  // employer identity
  { name: "tilde-home", re: /~\/[A-Za-z0-9._-]+/g, allow: /~\/<REPO>/ },
  { name: "org-domain", re: /\b[a-z0-9.-]+\.cloudflare\.(?:dev|com|net)\b/gi },
  { name: "org-token", re: /\bcloudflared?\b/gi },
  { name: "personal-domain", re: /\bcoey\.dev\b/gi },
  { name: "given-name", re: /\bjordan\b/gi },
  { name: "gh-handle", re: /\bacoyfellow\b/gi },
];

const files = Bun.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: bun tools/leak-scan.ts <fixture.json> [more...]");
  process.exit(1);
}

let totalHits = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const rule of RULES) {
    const matches = text.match(rule.re) ?? [];
    const real = matches.filter((m) => !(rule.allow && rule.allow.test(m)));
    if (real.length > 0) {
      totalHits += real.length;
      console.error(
        `LEAK [${rule.name}] in ${file}: ${real.length} hit(s), e.g. ${JSON.stringify(real[0]?.slice(0, 40))}`,
      );
    }
  }
}

if (totalHits > 0) {
  console.error(`\nFAIL: ${totalHits} leak(s) found.`);
  process.exit(1);
}
console.log(`leak-scan clean: ${files.length} file(s), no leaks.`);
