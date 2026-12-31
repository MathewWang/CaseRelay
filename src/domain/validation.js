export const assert = (v, msg = "参数无效") => {
  if (!v) throw Error(msg);
};
export const short = (s) =>
  String(s || "")
    .trim()
    .slice(0, 160);
export const mobileSites = ["ios", "android"];
export const platforms = ["admin", "web", ...mobileSites];
export function appSites(steps) {
  return mobileSites.filter((k) => steps?.some((s) => s.site === k));
}
export function selectedEnv(env, sites) {
  if (!sites) return env;
  assert(
    Array.isArray(sites) &&
      sites.length &&
      sites.every((k) => platforms.includes(k) && env[k]),
    "请选择有效的测试站点",
  );
  const selected = {
    ...env,
    admin: sites.includes("admin") ? env.admin : "",
    web: sites.includes("web") ? env.web : "",
  };
  for (const k of mobileSites) if (!sites.includes(k)) delete selected[k];
  return selected;
}
export function addresses(r, base) {
  return r.demo
    ? {
        admin: base + "/admin?id=" + r.id + (r.bug ? "&bug" : ""),
        web: base + "/web?id=" + r.id,
      }
    : Object.fromEntries(
        ["admin", "web"].filter((k) => r.env[k]).map((k) => [k, r.env[k]]),
      );
}
