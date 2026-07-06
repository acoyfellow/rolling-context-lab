import type { ProbeResult, TaskOutputAssertion } from "../types";

/** Evaluate a task model's final text without using another model as judge. */
export function evaluateTaskOutput(
  output: string,
  assertions: TaskOutputAssertion[],
): ProbeResult[] {
  const lower = output.toLowerCase();
  return assertions.map((assertion) => {
    const found = assertion.mustContain.filter((needle) =>
      lower.includes(needle.toLowerCase()),
    );
    const missing = assertion.mustContain.filter(
      (needle) => !lower.includes(needle.toLowerCase()),
    );
    const forbidden = (assertion.mustNotContain ?? []).filter((needle) =>
      lower.includes(needle.toLowerCase()),
    );
    return {
      probeId: assertion.id,
      passed: missing.length === 0 && forbidden.length === 0,
      found,
      missing,
      forbidden,
    };
  });
}
