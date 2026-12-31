import { check } from "./rules.mjs";
import { runner } from "./runner.mjs";
import { task_list } from "./task-list.mjs";
import { devices } from "./devices.mjs";
import { followup_actions } from "./followup-actions.mjs";
import { creation } from "./creation.mjs";
import { chat_actions } from "./chat-actions.mjs";
import { execution } from "./execution.mjs";
import { createShares } from "./shares.mjs";
import { shareStore } from "./share-store.mjs";
const shares = createShares(shareStore);
const actions = {
  ...task_list,
  ...devices,
  ...followup_actions,
  ...creation,
  ...chat_actions,
  ...execution,
  ...shares.actions,
};
export async function handler(event) {
  try {
    if (event.routeKey === "GET /cases/{token}")
      return await shares.read(event.pathParameters?.token);
    const body = JSON.parse(event.body);
    const claims = event.requestContext.authorizer?.jwt?.claims;
    let data;
    if (event.routeKey === "POST /team") {
      check(claims?.sub && claims.token_use === "id");
      check(
        typeof body.action === "string" && Object.hasOwn(actions, body.action),
        "未知操作",
      );
      data = await actions[body.action](
        claims.sub,
        claims["cognito:username"],
        body,
      );
    } else {
      check(event.routeKey === "POST /runner");
      data = await runner(event.headers.authorization?.split(" ")[1], body);
    }
    return {
      statusCode: 200,
      headers: {
        "cache-control": "no-store",
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
    };
  } catch (e) {
    return {
      statusCode: e.cause === "public" ? 403 : 400,
      body: JSON.stringify({
        error: e.cause === "public" ? e.message : "处理失败，请刷新后重试",
      }),
    };
  }
}
