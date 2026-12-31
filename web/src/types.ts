export type Site = "web" | "admin";
export interface Env {
  web: string;
  admin: string;
  repo: string;
}
export interface Account {
  id: string;
  site: Site;
  active: boolean;
  status: "checked" | "saved" | "expired";
  name: string;
}
export interface AccountPreset {
  id: string;
  site: Site;
  name: string;
  accountHint: string;
  hasPassword: boolean;
  note: string;
  savedAt: number;
}
export interface Step {
  site: Site;
  caseName: string;
  action:
    | "open"
    | "menu"
    | "click"
    | "hover"
    | "fill"
    | "select"
    | "clear"
    | "enter"
    | "reload"
    | "see"
    | "absent"
    | "url";
  target: string;
  value: string;
  scope?: string;
  label: string;
}
export interface Evidence {
  ok: boolean;
  skipped?: boolean;
  error?: string;
  shot?: string;
  category?: string;
  label: string;
  diagnostics?: {
    consoleErrors?: string[];
    networkErrors?: string[];
  };
}
export interface Group {
  name: string;
  start: number;
  end: number;
  status: "passed" | "failed" | "idle" | "running" | "blocked" | "skipped";
  reason?: string;
  attempts?: {
    number: number;
    status: string;
    setup: Evidence[];
    results: Evidence[];
  }[];
}
export interface Notes {
  changes?: {
    number: number;
    title: string;
    sha: string;
    included: number;
    total: number;
    partial: boolean;
  }[];
  pending?: { name: string; expected: string; needs: string }[];
  summary?: string;
}
export interface Proposal extends Notes {
  steps: Step[];
  needsLogin?: Site[];
  navigation?: {
    source: string;
    route: string[];
    reason: string;
    entries: string[];
  };
  use: Site[];
  env: Env;
  versions: Record<string, unknown>;
}
export interface Run extends Notes {
  id: number;
  title: string;
  scope: string;
  demo: boolean;
  env: Env;
  cases: Group[];
  plan: Step[];
  results: Evidence[];
  end?: number;
  status:
    | "passed"
    | "failed"
    | "blocked"
    | "queued"
    | "running"
    | "waiting"
    | "confirmed"
    | "partial"
    | "completed";
  approval?: string;

  error?: string;
  parentId?: number;
  caseStart?: number;
  step?: string;
  analyzing?: boolean;
  analysis?: string;
  goal?: string;
  agentName?: string;
  accountNames?: string[];
  setup?: Step[];
}
export interface Project {
  id: string;
  name: string;
  env: Env;
  runs: Run[];
  agent: {
    kind?: "codex" | "antigravity";
    name: string;
    root: string;
    model: string;
    files: string;
  };
  accounts: Account[];
  presets?: AccountPreset[];
  sessions: Site[];
  sessionLocked: boolean;
  projects: { id: string; name: string; count: number }[];
}
