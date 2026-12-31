import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const stack = process.env.CASERELAY_STACK || "caserelay-mvp";
const region = process.env.AWS_REGION || "us-east-2";
const aws = (...args) =>
  execFileSync("aws", [...args, "--region", region, "--no-cli-pager"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
const outputs = (name) =>
  Object.fromEntries(
    JSON.parse(
      aws(
        "cloudformation",
        "describe-stacks",
        "--stack-name",
        name,
        "--query",
        "Stacks[0].Outputs",
        "--output",
        "json",
      ),
    ).map((x) => [x.OutputKey, x.OutputValue]),
  );
const { Bucket, Origin, DistributionOrigin } = outputs(stack);
const key = "infra/" + randomUUID() + ".zip";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "caserelay-build-"));
const file = dir + "/bundle.zip";
try {
  fs.writeFileSync(
    dir + "/index.mjs",
    'export {handler} from "./cloud/index.mjs";',
  );
  execFileSync("zip", ["-qj", file, dir + "/index.mjs"]);
  execFileSync("zip", [
    "-q",
    file,
    "package.json",
    ...fs
      .readdirSync("cloud")
      .filter((name) => name.endsWith(".mjs"))
      .map((name) => "cloud/" + name),
    "src/domain/script-recipe.js",
    "src/domain/script-plan.js",
    ...["discovery", "test-data", "blind", "plan", "validation", "cases"].map(
      (n) => "src/domain/" + n + ".js",
    ),
  ]);
  aws("s3", "cp", file, "s3://" + Bucket + "/" + key);
  aws(
    "cloudformation",
    "deploy",
    "--stack-name",
    stack + "-team",
    "--template-file",
    "infra/team.yml",
    "--capabilities",
    "CAPABILITY_IAM",
    "--parameter-overrides",
    "Artifacts=" + Bucket,
    "ArtifactKey=" + key,
    "ConsoleOrigin=" +
      [...new Set([Origin, DistributionOrigin || Origin])].join(","),
    "--tags",
    "Application=CaseRelay",
  );
  const { Endpoint, ClientId, UserPool } = outputs(stack + "-team");
  const data = process.env.DATA_DIR || ".data";
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    data + "/team.json",
    JSON.stringify({
      api: Endpoint,
      client: ClientId,
      region,
      pool: UserPool,
      origin: Origin,
    }),
    { mode: 0o600 },
  );
  console.log("Team API ready", Endpoint);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
