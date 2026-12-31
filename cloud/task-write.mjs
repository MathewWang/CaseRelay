import { eventFor } from "./conversation.mjs";
import { matchesRoutine } from "./review.mjs";
import { settle } from "./followup.mjs";
import {
  TransactWriteItemsCommand,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { randomUUID } from "node:crypto";
import { check, statuses } from "./rules.mjs";
import { db, TableName, key, get, record } from "./store.mjs";
export async function put(
  pk,
  sk,
  value,
  previous,
  parentChange,
  routineChange,
  message,
  rootChange,
) {
  const item = record(pk, sk, value, previous);
  if (pk === "tasks") {
    const Key = key("queue/" + value.device, sk);
    const queue = statuses[value.status]
      ? {
          Put: {
            TableName,
            Item: {
              ...Key,
              data: {
                S: JSON.stringify({
                  id: sk,
                  status: value.status,
                  projectId: value.projectId,
                }),
              },
            },
          },
        }
      : { Delete: { TableName, Key } };
    const TransactItems = [{ Put: item }, queue];
    if (
      value.parentId &&
      ["cancelled", "blocked", "partial", "passed", "failed"].includes(
        value.status,
      )
    ) {
      const parent = await get("tasks", value.parentId);
      parentChange = { old: parent, next: settle(parent, value) };
    }
    if (value.parentId && !parentChange && previous?.status !== value.status) {
      const parent = await get("tasks", value.parentId);
      const next = structuredClone(parent);
      const item = next.report.pending[value.itemIndex];
      check(item?.active && item.childId === value.id, "补测记录已变更");
      item.result = value.status;
      parentChange = { old: parent, next };
    }
    if (rootChange)
      TransactItems.push({
        Put: record(
          "tasks",
          rootChange.old.id,
          rootChange.next,
          rootChange.old,
        ),
      });
    if (parentChange)
      TransactItems.push({
        Put: record(
          "tasks",
          parentChange.old.id,
          parentChange.next,
          parentChange.old,
        ),
      });
    const event = message || eventFor(value, previous, parentChange?.next);
    if (event) {
      const at = Date.now(),
        id = at + "-" + randomUUID();
      TransactItems.push({
        Put: record("chat/" + (value.parentId || value.id), id, {
          ...event,
          id,
          at,
        }),
      });
    }
    const partition = "routines/" + value.owner;
    if (
      value.routineId &&
      !value.sourceId &&
      ["review", "cancelled"].includes(value.status)
    ) {
      const r = await get(partition, value.routineId);
      if (matchesRoutine(value, r)) {
        if (
          value.status === "review" &&
          JSON.stringify(value.scenarios || []) ===
            JSON.stringify(r.scenarios || [])
        )
          routineChange = { old: r, next: { ...r, draftId: sk } };
        else if (r.draftId === sk)
          routineChange = { old: r, next: { ...r, draftId: undefined } };
      }
    }
    if (routineChange) {
      const { old, next } = routineChange;
      const priorId =
        value.status === "confirmed"
          ? old.confirmedId
          : value.status === "review"
            ? old.draftId
            : null;
      if (priorId && priorId !== sk) {
        const prior = await get("tasks", priorId);
        if (
          prior &&
          prior.status === value.status &&
          prior.owner === value.owner &&
          matchesRoutine(prior, old)
        ) {
          TransactItems.push({
            Put: record(
              "tasks",
              priorId,
              {
                ...prior,
                status: "archived",
                progress: "已有新版用例，原方案已存档",
              },
              prior,
            ),
          });
        }
      }
      TransactItems.push({
        Put: record(partition, old.id, next, old),
      });
    }
    await db.send(new TransactWriteItemsCommand({ TransactItems }));
  } else await db.send(new PutItemCommand(item));
}
