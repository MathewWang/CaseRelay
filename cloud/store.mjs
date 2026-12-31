import {
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
} from "@aws-sdk/client-dynamodb";
import { check } from "./rules.mjs";
export const db = new DynamoDBClient({});
export const TableName = process.env.TABLE;
export const key = (pk, sk) => ({ pk: { S: pk }, sk: { S: sk } });
const decode = (item) => item && JSON.parse(item.data.S);
export async function get(pk, sk) {
  return decode(
    (
      await db.send(
        new GetItemCommand({
          TableName,
          Key: key(pk, sk),
          ConsistentRead: true,
        }),
      )
    ).Item,
  );
}
export function record(pk, sk, value, previous) {
  const data = JSON.stringify(value);
  check(Buffer.byteLength(data) < 350000, "任务内容过大");
  const item = { TableName, Item: { ...key(pk, sk), data: { S: data } } };
  if (previous) {
    item.ConditionExpression = "#d=:prev";
    item.ExpressionAttributeNames = { "#d": "data" };
    item.ExpressionAttributeValues = {
      ":prev": { S: JSON.stringify(previous) },
    };
  }
  return item;
}
export const projectKey = (t) => t.device + "/" + (t.projectId || "default");
export async function list(
  pk,
  limit = 100,
  oldest = false,
  prefix = "",
  scope = "",
  include = () => true,
) {
  const result = [];
  let cursor;
  do {
    const page = await db.send(
      new QueryCommand({
        TableName,
        KeyConditionExpression: prefix
          ? "pk=:pk AND begins_with(sk,:prefix)"
          : "pk=:pk",
        ExpressionAttributeValues: {
          ":pk": { S: pk },
          ...(prefix ? { ":prefix": { S: prefix } } : {}),
        },
        Limit: scope ? Math.min(limit, 100) : limit - result.length,
        ScanIndexForward: oldest,
        ExclusiveStartKey: cursor,
        ConsistentRead: true,
      }),
    );
    for (const item of page.Items) {
      const row = decode(item);
      if ((!scope || projectKey(row) === scope) && include(row))
        result.push(row);
      if (result.length === limit) break;
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor && result.length < limit);
  return result;
}
