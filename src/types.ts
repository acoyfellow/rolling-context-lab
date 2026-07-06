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

export interface ExperimentConfig {
  name: string;
  fixture: string;
  modelWindowTokens: number;
  activePercents: number[];
  recentTailPercent: number;
  strategies: Array<"full" | "threshold" | "rolling" | "structured">;
  compactor: "fixture" | "anthropic";
  output: string;
  generatedAt?: string;
}

export interface RunResult {
  strategy: string;
  activePercent: number;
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
}

export interface ExperimentResult {
  schemaVersion: 1;
  generatedAt: string;
  config: ExperimentConfig;
  disclosure: string;
  runs: RunResult[];
}
