import { assert } from "../domain/validation.js";
export const accountRoutes = {
  async "/login"({ state, sessions }, d) {
    await sessions.login(d.site, state.env[d.site], d.name);
    return {};
  },
  async "/capture"({ state, sessions }, d) {
    await sessions.capture(d.site, state.env[d.site], d.current === true);
    return sessions.sessionInfo();
  },
  async "/accounts"({ state, sessions, view }, d) {
    if (d.action === "restore") sessions.restore();
    else {
      assert(["admin", "web"].includes(d.site), "请选择站点");
      if (d.action === "select") sessions.select(d.site, d.id);
      else if (d.action === "forget") sessions.forget(d.site, d.id);
      else if (d.action === "check") {
        assert(sessions.sessionInfo().includes(d.site), "请先登录");
        await sessions.inspect({ [d.site]: state.env[d.site] }, false, [
          d.site,
        ]);
      } else throw Error("未知账号操作");
    }
    return view(state);
  },
  "/logout"({ sessions }) {
    sessions.clearSessions();
    return [];
  },
};
