import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
const dir = process.env.DATA_DIR || ".data";
const { region, pool } = JSON.parse(fs.readFileSync(dir + "/team.json"));
const Username = process.argv[2];
if (!/^[A-Za-z][\w.-]{1,40}$/.test(Username || ""))
  throw Error("请输入成员用户名");
const home = fs.mkdtempSync(os.tmpdir() + "/caserelay-invite-");
const file = home + "/request";
const Password = randomBytes(20).toString("base64url") + "Q9!a";
const target = dir + "/member-" + Username + ".txt";
function call(command, fields) {
  fs.writeFileSync(
    file,
    JSON.stringify({ UserPoolId: pool, Username, ...fields }),
    { mode: 0o600 },
  );
  execFileSync(
    "aws",
    [
      "cognito-idp",
      command,
      "--region",
      region,
      "--cli-input-json",
      "file://" + file,
      "--no-cli-pager",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}
try {
  if (fs.existsSync(target)) throw Error("本机已有此账号的登录文件");
  call("admin-create-user", { MessageAction: "SUPPRESS" });
  fs.writeFileSync(target, Username + "\n" + Password + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  call("admin-set-user-password", { Password, Permanent: true });
  console.log("登录文件已生成，请妥善保存", target);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
