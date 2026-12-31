import { prepareMobile, type Targets, type MobileRequest } from "./mobile";
export type AccountPreset = {
  id: string;
  site: "web" | "admin";
  name: string;
  accountHint: string;
  hasPassword: boolean;
  note: string;
  savedAt: number;
};
export type Project = {
  mobile?: Targets;
  canSwitchAgent?: boolean;
  agentKind?: "codex" | "antigravity";
  id: string;
  name: string;
  env: { web: string; admin: string; repo: string };
  sessions: string[];
  expired?: string[];
  locked?: boolean;
  presets?: AccountPreset[];
  linked: string[];
  limit: number;
  projects: { id: string; name: string }[];
};
import { request, connect, connectionError } from "../connection";
import { ref } from "vue";
export type Link = {
  projectId?: string;
  project: string;
  repo: string;
  sites: string[];
};
export type Device = Link & {
  backupAt?: number;
  upgradeRequired?: boolean;
  projects?: Link[];
  limit?: number;
  used?: number;
  id: string;
  owner: string;
  name: string;
  project: string;
  repo: string;
  sites: string[];
  seen: number;
};
export type CaseStep = {
  scope?: string;
  site: string;
  caseName: string;
  action: string;
  target: string;
  value: string;
  label?: string;
};
export type Scenario = {
  priority: "P0" | "P1";
  title: string;
  symptom: string;
  precondition: string;
  steps: string;
  expected: string;
};
export type Routine = {
  scenarios?: Scenario[];
  originId?: string;
  reuseId?: string;
  pr?: number;
  readOnlyBlind?: boolean;
  revision?: string;
  confirmedId?: string;
  draftId?: string;
  id: string;
  generated?: number;
  sourceId?: string;
  title: string;
  dataPlan?: string;
  goal: string;
  device: string;
  projectId?: string;
  project: string;
  sites: string[];
};
export type Task = {
  confirmedAt?: number;
  stable?: boolean;
  scenarios?: Scenario[];
  revision?: string;
  legacySteps?: string[];
  planInputs?: CaseStep[];
  id: string;
  owner: string;
  name: string;
  project: string;
  title: string;
  device: string;
  projectId?: string;
  created: number;
  dataPlan?: string;
  goal: string;
  parentId?: string;
  followUp?: string;
  actionHint?: string;
  finishNote?: string;
  hasIssues?: boolean;
  hasFailure?: boolean;
  hasBlock?: boolean;
  liveCase?: string;
  skipCase?: string;
  reuseId?: string;
  instruction?: string;
  remaining?: number;
  routineId?: string;
  sourceId?: string;
  refresh?: boolean;
  pr: number;
  batch?: string;
  by?: "merged" | "created";
  day?: string;
  total?: number;
  status: string;
  progress?: string;
  sites: string[];
  report?: {
    mobile?: { site: string; kind: string; app: string }[];
    summary?: string;
    analysis?: string;
    error?: string;
    steps?: string[];
    inputs?: CaseStep[];
    blind?: boolean;
    cases?: {
      name: string;
      attempts: number;
      finalStatus?: string;
      start?: number;
      end?: number;
      trace?: {
        status: string;
        reason?: string;
        step?: number;
        setup?: boolean;
        category?: string;
      }[];
      status: string;
      reason?: string;
    }[];
    changes?: { number: number; title: string; sha: string }[];
    pending?: {
      name: string;
      needs: string;
      expected?: string;
      result?: string;
      caseIndex?: number;
      original?: string;
      limited?: boolean;
      manual?: boolean;
      verifiedAt?: number;
      verifiedBy?: string;
      childId?: string;
      active?: boolean;
      note?: string;
    }[];
    images?: number[];
    imageSteps?: Record<number, number>;
    imageError?: boolean;
  };
};
export type Board = {
  routinePlans?: Task[];
  routineRuns?: Task[];
  archived?: Pick<Task, "device" | "project" | "projectId">[];
  routines?: Routine[];
  name: string;
  user: string;
  devices: Device[];
  tasks: Task[];
};
let config: { api: string; client: string; region: string };
const key = "caserelay-id";
export const signedIn = ref(!!sessionStorage.getItem(key));
export const local = ref<Project>();
export const attached = ref("");
export const pairingError = ref("");
export async function init() {
  config = await (await fetch("/config.json", { cache: "no-store" })).json();
  try {
    if (await connect()) {
      local.value = await localCall<Project>("team/project");
      attached.value =
        (await localCall<{ device?: string }>("team/wake")).device || "";
    }
  } catch (e) {
    pairingError.value = connectionError.value || (e as Error).message;
    local.value = undefined;
  }
}
export async function localCall<T>(
  path: string,
  fields: object = {},
): Promise<T> {
  const r = await request("/" + path, {
    projectId: localStorage.getItem("relayProject") || "default",
    ...fields,
  });
  const data = await r.json();
  if (r.status === 401) {
    local.value = undefined;
    pairingError.value = "连接已失效，请重新授权。";
  }
  if (!r.ok) throw Error(data.error);
  return data;
}
export async function login(USERNAME: string, PASSWORD: string) {
  const r = await fetch(
    "https://cognito-idp." + config.region + ".amazonaws.com/",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        ClientId: config.client,
        AuthFlow: "USER_PASSWORD_AUTH",
        AuthParameters: { USERNAME, PASSWORD },
      }),
    },
  );
  const result = await r.json();
  if (!r.ok || !result.AuthenticationResult)
    throw Error("登录失败，请核对团队账号和密码");
  sessionStorage.setItem(key, result.AuthenticationResult.IdToken);
  signedIn.value = true;
}
export function logout() {
  sessionStorage.removeItem(key);
  sessionStorage.removeItem("caserelay-session");
  location.replace("/");
}
export async function team<T>(action: string, fields: object = {}): Promise<T> {
  const r = await fetch(config.api + "/team", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + sessionStorage.getItem(key),
    },
    body: JSON.stringify({ action, ...fields }),
  });
  if (r.status === 401) {
    signedIn.value = false;
    sessionStorage.removeItem(key);
    throw Error("登录已过期，请重新登录");
  }
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "工作区请求失败");
  if (
    data.mobileCheck &&
    ["start", "startRoutine", "runCases"].includes(action)
  ) {
    const check: MobileRequest = data.mobileCheck;
    if ("mobileTicket" in fields) throw Error("用例已变化，请重新开始");
    const mobileTicket = await prepareMobile((choices) =>
      localCall("team/mobile", { ...check, action: "check", choices }),
    );
    return team<T>(action, {
      ...fields,
      mobileTicket,
      mobileSource: check.source,
      mobileVersion: check.version,
    });
  }
  return data;
}
export async function wake() {
  if (local.value)
    await localCall("team/wake").catch(() => {
      local.value = undefined;
    });
}
export function caseURL(token: string) {
  return config.api + "/cases/" + encodeURIComponent(token);
}
