#!/usr/bin/env bun
// Deterministic sanitizer/extractor for local Pi session logs.
//
// CONTRACT (receipt-15):
//   - reads a RAW ~/.pi/agent/sessions/*.jsonl (PRIVATE, on this machine only)
//   - emits ONLY a sanitized, compact fixture to fixtures/real/<family>.json
//   - raw content NEVER copied verbatim; every text field passes the redactor
//   - provenance reduced to sha256(raw path)+date+family (no path, no name)
//   - ground truth is DERIVED from action order (last successful write/edit to
//     a path = that path's final state), never hand-authored
//
// Usage:
//   bun tools/sanitize-session.ts <raw.jsonl> <family> <out.json> [--maxEvents N]
//
// The output is reviewed by a leak scan (tools/leak-scan.ts) and an adversarial
// reviewer BEFORE it is trusted. This tool does not commit anything.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

// ---------- redaction ----------
interface Redactor {
  name: string;
  re: RegExp;
  repl: string;
}

const REDACTORS: Redactor[] = [
  // credentials / tokens
  {
    name: "jwt",
    re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    repl: "<REDACTED_JWT>",
  },
  { name: "openai-key", re: /sk-[A-Za-z0-9_-]{20,}/g, repl: "<REDACTED_KEY>" },
  {
    name: "bearer",
    re: /\bBearer\s+[A-Za-z0-9._-]{16,}/gi,
    repl: "Bearer <REDACTED>",
  },
  {
    name: "access-header",
    re: /[a-z-]*access-token[^\s"']*/gi,
    repl: "access-token<REDACTED>",
  },
  { name: "aws", re: /AKIA[0-9A-Z]{16}/g, repl: "<REDACTED_AWS>" },
  { name: "ghp", re: /gh[pousr]_[A-Za-z0-9]{20,}/g, repl: "<REDACTED_GH>" },
  {
    name: "generic-secret",
    re: /\b(?:api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*["']?[A-Za-z0-9._\-/+]{12,}["']?/gi,
    repl: "$1=<REDACTED>",
  },
  // PII / infra
  {
    name: "email",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    repl: "<EMAIL>",
  },
  {
    name: "cf-internal",
    re: /\b[a-z0-9.-]+\.(?:cfdata\.org|cloudflareaccess\.com)\b/gi,
    repl: "<INTERNAL_HOST>",
  },
  // employer identity: domains, org token. Env-configurable (SANITIZE_ORG),
  // default scrubs the known org so nothing is hardcoded as "safe".
  ...(() => {
    const org = process.env.SANITIZE_ORG ?? "cloudflare";
    if (!org) return [] as Redactor[];
    const e = org.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [
      {
        name: "org-domain",
        re: new RegExp(`\\b[a-z0-9.-]+\\.${e}\\.(?:dev|com|net|org)\\b`, "gi"),
        repl: "<ORG_HOST>",
      },
      {
        name: "org-email-dom",
        re: new RegExp(`@${e}\\.[a-z]{2,}`, "gi"),
        repl: "@<ORG>.example",
      },
      {
        name: "org-token",
        re: new RegExp(`\\b${e}d?\\b`, "gi"),
        repl: "<ORG>",
      },
    ] as Redactor[];
  })(),
  { name: "ipv4", re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, repl: "<IP>" },
  {
    name: "localhost-port",
    re: /\blocalhost:\d+\b/g,
    repl: "localhost:<PORT>",
  },
  // macOS/tmp machine-specific temp dirs (contain random per-machine ids)
  { name: "mac-tmp", re: /\/var\/folders\/[A-Za-z0-9._\/+-]+/g, repl: "<TMP>" },
  {
    name: "tmp-abs",
    re: /\/private\/var\/folders\/[A-Za-z0-9._\/+-]+/g,
    repl: "<TMP>",
  },
  // local absolute paths -> generic repo root (do BEFORE username scrub)
  { name: "home-path", re: /\/Users\/[A-Za-z0-9._-]+/g, repl: "<HOME>" },
  { name: "home-path-linux", re: /\/home\/[A-Za-z0-9._-]+/g, repl: "<HOME>" },
  // tilde home shorthand: ~/word/... exposes working-dir + employer
  { name: "tilde-home", re: /~\/[A-Za-z0-9._-]+/g, repl: "~/<REPO>" },
  // bare local username anywhere (git config, URLs, prompts). Env-driven so the
  // tool has no hardcoded identity; defaults to the current OS user.
  {
    name: "local-username",
    re: new RegExp(
      `\\b${(process.env.SANITIZE_USERNAME ?? process.env.USER ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
      "gi",
    ),
    repl: "<USER>",
  },
  // github handle often paired with the person (acoyfellow)
  { name: "gh-handle", re: /\bacoyfellow\b/gi, repl: "<USER>" },
  // personal domains / given name that directly re-identify the author.
  // Env-configurable via SANITIZE_DOMAINS (comma sep) and SANITIZE_NAMES.
  { name: "personal-domain", re: /\bcoey\.dev\b/gi, repl: "<SITE>" },
  { name: "given-name", re: /\bjordan\b/gi, repl: "<NAME>" },
  ...(process.env.SANITIZE_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => ({
      name: `domain-${d}`,
      re: new RegExp(`\\b${d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"),
      repl: "<SITE>",
    })),
  // person names embedded in archive/decision/incident path segments, e.g.
  // .context/lee/..., 2026-04-19-johann-ikea-...  These are PII in path form.
  // Extra names can be supplied via SANITIZE_NAMES (comma-separated).
  ...(process.env.SANITIZE_NAMES ?? "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => ({
      name: `name-${n}`,
      re: new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"),
      repl: "<NAME>",
    })),
];

function redact(text: string): string {
  let out = text;
  for (const r of REDACTORS) {
    // guard: an empty-pattern username regex (\b\b) would match everywhere
    if (r.name === "local-username" && r.re.source === "\\b\\b") continue;
    out = out.replace(r.re, r.repl);
  }
  return out;
}

// ---------- extraction ----------
interface RawMessage {
  type?: string;
  message?: {
    role?: string;
    content?: unknown;
  };
}

// A compact, sanitized event. Volatile tool OUTPUT is heavily truncated + never
// used for truth; only actions and their targets carry derivable state.
export interface SanitEvent {
  id: string;
  role: "user" | "assistant" | "tool";
  kind: "text" | "toolCall" | "toolResult";
  tool?: string;
  target?: string; // e.g. a file path (redacted) for write/edit
  content: string; // redacted + truncated
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + " …[truncated]" : s;
}

function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => {
        if (typeof c === "string") return c;
        if (c && typeof c === "object") {
          const o = c as Record<string, unknown>;
          if (o.type === "text") return String(o.text ?? "");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

export interface Extraction {
  events: SanitEvent[];
  // derived truth: final state per file path (last successful write/edit target)
  fileFinalOp: Map<string, string>; // path -> "write" | "edit"
  fileOpOrder: string[]; // ordered distinct paths touched
}

export function extractSanitizedSession(
  rawLines: string[],
  maxEvents: number,
  reducedProvenance: boolean,
): Extraction {
  const events: SanitEvent[] = [];
  const targetAliases = new Map<string, string>();
  const aliasTarget = (path: string): string => {
    if (!reducedProvenance) return path;
    let alias = targetAliases.get(path);
    if (!alias) {
      alias = `<TARGET-${targetAliases.size + 1}>`;
      targetAliases.set(path, alias);
    }
    return alias;
  };
  const opaque = (label: string, original: string): string => {
    if (!reducedProvenance) return original;
    // Preserve only a coarse 200-character size bucket for approximate context
    // pressure. Exact message lengths form a high-dimensional session fingerprint.
    const bucket = Math.max(200, Math.ceil(original.length / 200) * 200);
    return `${label}${"x ".repeat(Math.ceil(Math.max(0, bucket - label.length) / 2)).slice(0, Math.max(0, bucket - label.length))}`;
  };
  const fileFinalOp = new Map<string, string>();
  const fileOpOrder: string[] = [];
  let counter = 0;

  for (const line of rawLines) {
    if (events.length >= maxEvents) break;
    let d: RawMessage;
    try {
      d = JSON.parse(line) as RawMessage;
    } catch {
      continue;
    }
    if (d.type !== "message" || !d.message) continue;
    const role = d.message.role;
    const content = d.message.content;

    if (role === "user" || role === "assistant") {
      // text parts
      const text = extractText(content).trim();
      if (text) {
        events.push({
          id: `e${counter++}`,
          role,
          kind: "text",
          content: opaque(`[${role} text] `, truncate(redact(text), 800)),
        });
      }
      // tool calls (actions)
      if (Array.isArray(content)) {
        for (const c of content) {
          if (!c || typeof c !== "object") continue;
          const o = c as Record<string, unknown>;
          if (o.type !== "toolCall") continue;
          const tool = String(o.name ?? "");
          const args = (o.arguments ?? {}) as Record<string, unknown>;
          const path =
            typeof args.path === "string"
              ? aliasTarget(redact(args.path))
              : undefined;
          if ((tool === "write" || tool === "edit") && path) {
            if (!fileFinalOp.has(path)) fileOpOrder.push(path);
            fileFinalOp.set(path, tool);
          }
          events.push({
            id: `e${counter++}`,
            role: "assistant",
            kind: "toolCall",
            tool,
            ...(path ? { target: path } : {}),
            content: opaque(
              `[action: ${tool}] `,
              truncate(
                redact(
                  `${tool}(${path ? `path=${path}` : Object.keys(args).slice(0, 3).join(",")})`,
                ),
                200,
              ),
            ),
          });
        }
      }
    } else if (role === "toolResult") {
      // Volatile output: NEVER used for truth and the highest PII-risk surface
      // (directory listings, logs, file trees full of names). Reduce to a short
      // structural signature: first meaningful line + byte size. Drop the body.
      const text = extractText(content).trim();
      const firstLine = text.split("\n").find((l) => l.trim().length > 0) ?? "";
      const looksLikeListing =
        (text.match(/\n/g)?.length ?? 0) > 4 &&
        /(^|\n)\s*[.\/]|\.md|\.ts|\.json|\.mjs/.test(text);
      const summary = looksLikeListing
        ? `[output: ${text.length} bytes, multi-line listing elided]`
        : truncate(firstLine, 160);
      events.push({
        id: `e${counter++}`,
        role: "tool",
        kind: "toolResult",
        content: opaque("[tool output] ", truncate(redact(summary), 200)),
      });
    }
  }
  return { events, fileFinalOp, fileOpOrder };
}

export function buildSanitizedFixture(
  rawPath: string,
  family: string,
  maxEvents: number,
  reducedProvenance: boolean,
) {
  const raw = readFileSync(rawPath, "utf8").split("\n").filter(Boolean);
  const { events, fileFinalOp, fileOpOrder } = extractSanitizedSession(
    raw,
    maxEvents,
    reducedProvenance,
  );
  const derivedFileState = fileOpOrder.map((path) => ({
    path,
    finalOp: fileFinalOp.get(path)!,
  }));
  const rawPathSha = createHash("sha256")
    .update(rawPath)
    .digest("hex")
    .slice(0, 16);
  const publicFixtureSha = createHash("sha256")
    .update(JSON.stringify({ family, events, derivedFileState }))
    .digest("hex")
    .slice(0, 16);
  const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(rawPath);
  const date = reducedProvenance
    ? "redacted"
    : dateMatch
      ? dateMatch[1]
      : "unknown";
  const sha = reducedProvenance ? publicFixtureSha : rawPathSha;
  return {
    id: `real-${family}`,
    family,
    provenance: {
      sessionSha: sha,
      date,
      source: "local-pi-session (sanitized)",
    },
    eventCount: events.length,
    derivedFileState,
    events,
  };
}

function main(): void {
  const [rawPath, family, outPath] = Bun.argv.slice(2);
  const maxIdx = Bun.argv.indexOf("--maxEvents");
  const reducedProvenance = Bun.argv.includes("--reduced-provenance");
  const maxEvents = maxIdx >= 0 ? Number(Bun.argv[maxIdx + 1]) : 600;
  if (!rawPath || !family || !outPath) {
    console.error(
      "Usage: bun tools/sanitize-session.ts <raw.jsonl> <family> <out.json> [--maxEvents N] [--reduced-provenance]",
    );
    process.exit(1);
  }
  const fixture = buildSanitizedFixture(
    rawPath,
    family,
    maxEvents,
    reducedProvenance,
  );
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(fixture, null, 2));
  console.log(
    `sanitized ${fixture.eventCount} events -> ${outPath} (fixture=${fixture.provenance.sessionSha} files=${fixture.derivedFileState.length})`,
  );
}

if (import.meta.main) main();
