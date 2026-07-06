import type { Probe, ProbeResult, RenderedContext } from "../types";

export function evaluateRetention(
  context: RenderedContext,
  probes: Probe[],
): ProbeResult[] {
  const text = context.messages.map((message) => message.content).join("\n");
  const lower = text.toLowerCase();

  return probes.map((probe) => {
    const found = probe.mustContain.filter((needle) =>
      lower.includes(needle.toLowerCase()),
    );
    const missing = probe.mustContain.filter(
      (needle) => !lower.includes(needle.toLowerCase()),
    );
    const forbidden = (probe.mustNotContain ?? []).filter((needle) =>
      lower.includes(needle.toLowerCase()),
    );

    return {
      probeId: probe.id,
      passed: missing.length === 0 && forbidden.length === 0,
      found,
      missing,
      forbidden,
    };
  });
}
