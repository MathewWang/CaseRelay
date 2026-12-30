import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";

// The web page cannot authorize its own access. Require a separate local action.
export async function requestConsent(origin) {
  if (process.platform === "darwin") {
    const script = `on run argv
 set promptText to "允许 " & (item 1 of argv) & " 在此浏览器会话中连接本机 Agent？" & return & return & "工作区将能读取和配置项目与站点、启动测试登录并绑定执行设备。仅在你刚刚发起连接时允许。授权最长 12 小时。"
 set answer to display dialog promptText buttons {"取消", "允许连接"} default button "取消" cancel button "取消" with title "CaseRelay" giving up after 90
 if gave up of answer then return "timeout"
 return button returned of answer
end run`;
    try {
      const { stdout } = await promisify(execFile)(
        "/usr/bin/osascript",
        ["-e", script, origin],
        { timeout: 95000 },
      );
      return stdout.trim() === "允许连接";
    } catch (e) {
      if (e.stderr?.includes("(-128)")) return false;
    }
  }
  const code = randomBytes(6).toString("hex");
  console.log(
    "CaseRelay",
    origin,
    "请求管理项目、站点登录和设备绑定。仅在本人发起时使用一次性配对码（60 秒内有效）",
    code,
  );
  return code;
}
