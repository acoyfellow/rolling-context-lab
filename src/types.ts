export type EventRole = "system" | "user" | "assistant" | "tool";

export type MemoryKind =
  | "goal"
  | "file"
  | "constraint"
  | "decision"
  | "correction"
  | "failure"
  | "unresolved"
  | "completion";

export interface Annotation {
  id: string;
  kind: MemoryKind;
  statement: string;
  supersedes?: string;
}

export interface AgentEvent {
  id: string;
  role: EventRole;
  content: string;
  annotations?: Annotation[];
}

export interface MemoryItem extends Annotation {
  sourceEventIds: string[];
  status: "active" | "superseded";
}

export interface StructuredMemory {
  items: MemoryItem[];
}

export interface RenderedContext {
  messages: AgentEvent[];
  estimatedTokens: number;
  exposedEventIds: string[];
}

export interface CompactionUsage {
  inputTokens: number;
  outputTokens: number;
  calls: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  models?: string[];
}

export interface StrategyState {
  visible: AgentEvent[];
  summary?: string;
  memory?: StructuredMemory;
  evictedEventIds: string[];
  usage: CompactionUsage;
}

export interface Budget {
  modelWindowTokens: number;
  activePercent: number;
  activeTokens: number;
  recentTailTokens: number;
}

export interface CompactionRequest {
  previousSummary?: string;
  previousMemory?: StructuredMemory;
  events: AgentEvent[];
  mode: "prose" | "structured";
}

export interface CompactionResult {
  summary?: string;
  memory?: StructuredMemory;
  usage: CompactionUsage;
}

export interface Compactor {
  readonly name: string;
  compact(request: CompactionRequest): Promise<CompactionResult>;
}

export interface ContextStrategy {
  readonly name: string;
  initialize(): StrategyState;
  ingest(
    state: StrategyState,
    event: AgentEvent,
    budget: Budget,
    compactor: Compactor,
  ): Promise<StrategyState>;
  render(state: StrategyState, budget: Budget): RenderedContext;
}

export interface Probe {
  id: string;
  kind: MemoryKind | "negative";
  description: string;
  mustContain: string[];
  mustNotContain?: string[];
}

export interface ProbeResult {
  probeId: string;
  passed: boolean;
  found: string[];
  missing: string[];
  forbidden: string[];
}

export interface TaskOutputAssertion {
  id: string;
  mustContain: string[];
  mustNotContain?: string[];
}

export interface MemoryIntegrityResult {
  unsupportedMemoryItems: string[];
  supersessionErrors: string[];
}

export interface BehavioralReplayConfig {
  provider: "cloudflare-gateway";
  model: string;
  maxTokens: number;
}

export interface ExperimentConfig {
  name: string;
  fixture: string;
  fixtureScale?: number;
  modelWindowTokens: number;
  activePercents: number[];
  recentTailPercent: number;
  strategies: Array<"full" | "threshold" | "rolling" | "structured">;
  compactor: "fixture" | "anthropic" | "cloudflare-gateway";
  model?: string;
  trials?: number;
  resume?: boolean;
  behavioralReplay?: BehavioralReplayConfig;
  output: string;
  generatedAt?: string;
}

export interface BehavioralCheck {
  id: string;
  passed: boolean;
  expected: string | boolean;
  actual: unknown;
}

export interface BehavioralReplayResult {
  output: string;
  checksPassed: number;
  checksTotal: number;
  checks: BehavioralCheck[];
  usage: CompactionUsage;
}

export interface RunResult {
  strategy: string;
  activePercent: number;
  trial: number;
  budget: Budget;
  finalContextTokens: number;
  peakContextTokens: number;
  exposedRawEvents: number;
  evictedEvents: number;
  compactionUsage: CompactionUsage;
  probesPassed: number;
  probesTotal: number;
  probes: ProbeResult[];
  memoryIntegrity: MemoryIntegrityResult | null;
  behavioralReplay: BehavioralReplayResult | null;
}

export interface ExperimentResult {
  schemaVersion: 1;
  generatedAt: string;
  config: ExperimentConfig;
  disclosure: string;
  runs: RunResult[];
}
