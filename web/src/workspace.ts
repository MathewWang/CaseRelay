import { computed, ref, shallowRef } from "vue";
import type { Project, Run } from "./types";
import { api } from "./api";
export const project = shallowRef<Project>();
export const state = computed(() => project.value!);
export const panel = ref<
  | ""
  | "projects"
  | "settings"
  | "agent"
  | "cases"
  | "issues"
  | "device"
  | "waiting"
  | "task"
  | "report"
  | "rename"
  | "create"
>("");
export const activeId = ref<number>();
export const active = computed(() =>
  project.value?.runs.find((r) => r.id === activeId.value),
);
export const toast = ref("");
let timer: number;
export function note(message: string) {
  toast.value = message;
  clearTimeout(timer);
  timer = window.setTimeout(() => (toast.value = ""), 3200);
}
export function close() {
  panel.value = "";
}
export function detail(id: number) {
  activeId.value = id;
  panel.value = "report";
}
export function update(next: Project) {
  project.value = next;
  document.title = next.name + " · CaseRelay";
  if (!location.search)
    history.replaceState(null, "", "/?project=" + next.id + location.hash);
}
let syncing = false;
export async function sync() {
  if (syncing) return;
  syncing = true;
  const previous = project.value;
  try {
    const next = await api("state");
    if (project.value === previous) update(next);
  } finally {
    syncing = false;
  }
}
export const filters = ref({ tab: 0, site: "", q: "", page: 1 });
export function reset() {
  filters.value = { tab: 0, site: "", q: "", page: 1 };
}
export async function createRun(payload: object, confirm = false) {
  const next = await api("run", payload);
  if ("loginForRetry" in next) return next.loginForRetry;
  update(next);
  reset();
  const id = next.runs[0].id;
  detail(id);
  if (confirm) update(await api("approve", { id }));
}
export const startOptions = ref<{
  demo?: boolean;
  restore?: boolean;
  pr?: number;
}>({});
export function start(options: typeof startOptions.value = {}) {
  startOptions.value = options;
  panel.value = "task";
}
export const reviewKey = computed(() => "relay-review-" + state.value.id);
export const hasReview = ref(false);
export const stamp = (id: number) =>
  new Date(id).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
export const codes = {
  passed: 0,
  completed: 0,
  running: 1,
  queued: 1,
  waiting: 2,
  confirmed: 2,
  failed: 3,
  blocked: 3,
  partial: 4,
};
export const colors = ["#0a966c", "#5267e9", "#c78012", "#dd495d", "#bf8614"];
export function color(run: Run) {
  return colors[codes[run.status]];
}
