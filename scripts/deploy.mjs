import { isConsoleOrigin } from "../src/domain/origin.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const stack = process.env.CASERELAY_STACK || "caserelay-mvp";
const region = process.env.AWS_REGION || "us-east-2";
function aws(...args) {
  return execFileSync("aws", [...args, "--region", region, "--no-cli-pager"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}
const { CASERELAY_DOMAIN: domain, CASERELAY_CERTIFICATE: certificate } =
  process.env;
if (
  (domain || certificate) &&
  (!domain ||
    !isConsoleOrigin("https://" + domain) ||
    !certificate?.startsWith("arn:aws:acm:us-east-1:"))
)
  throw Error("Provide a DNS name and an issued us-east-1 ACM certificate ARN");
const file = "infra/aws.yml";
aws("cloudformation", "validate-template", "--template-body", "file://" + file);
console.log("Deploying CaseRelay console", stack, region);
aws(
  "cloudformation",
  "deploy",
  "--template-file",
  file,
  "--stack-name",
  stack,
  "--no-fail-on-empty-changeset",
  ...(domain
    ? [
        "--parameter-overrides",
        "DomainName=" + domain,
        "CertificateArn=" + certificate,
      ]
    : []),
  "--tags",
  "Application=CaseRelay",
);
const outputs = JSON.parse(
  aws(
    "cloudformation",
    "describe-stacks",
    "--stack-name",
    stack,
    "--query",
    "Stacks[0].Outputs",
    "--output",
    "json",
  ),
);
const { Bucket, Origin } = Object.fromEntries(
  outputs.map((o) => [o.OutputKey, o.OutputValue]),
);
if (!isConsoleOrigin(Origin) || !Bucket)
  throw Error("Unexpected stack outputs");
const dir = process.env.DATA_DIR || ".data";
if (!process.argv.includes("--web-only"))
  execFileSync(process.execPath, ["scripts/team.mjs"], { stdio: "inherit" });
const config = JSON.parse(fs.readFileSync(dir + "/team.json"));
if (config.origin !== Origin || config.region !== region)
  throw Error("Mismatched workspace");
fs.writeFileSync(
  dir + "/public.json",
  JSON.stringify({ api: config.api, client: config.client, region }),
);
aws(
  "s3",
  "cp",
  dir + "/public.json",
  "s3://" + Bucket + "/config.json",
  "--cache-control",
  "no-store",
);
for (const name of fs.readdirSync("dist/assets")) {
  if (!/^[\w-]+\.(js|css)$/.test(name)) throw Error("Unexpected asset " + name);
  aws(
    "s3",
    "cp",
    "dist/assets/" + name,
    "s3://" + Bucket + "/assets/" + name,
    "--cache-control",
    "public,max-age=31536000,immutable",
  );
}
aws(
  "s3",
  "cp",
  "dist/index.html",
  "s3://" + Bucket + "/index.html",
  "--cache-control",
  "no-store",
);
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
fs.writeFileSync(dir + "/console.json", JSON.stringify({ origin: Origin }), {
  mode: 0o600,
});
console.log(Origin);
