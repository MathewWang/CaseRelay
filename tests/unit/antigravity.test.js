import test from "node:test";
import assert from "node:assert/strict";
import { parseResult, invoke } from "../../src/agents/antigravity.js";
test("Antigravity only uses a successful structured result and rejects image input", async () => {
  const data = (status) =>
    '{"event":"init"}\n' +
    JSON.stringify({
      event: "result",
      result: { status, response: "ignored", structured_output: { steps: [] } },
    });
  assert.deepEqual(parseResult(data("SUCCESS")), { steps: [] });
  assert.throws(() => parseResult(data("ERROR")));
  await assert.rejects(invoke({}, "", {}, Buffer.alloc(1)), /暂不支持图片/);
});
