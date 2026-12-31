import { PutItemCommand, DeleteItemCommand } from "@aws-sdk/client-dynamodb";
import { db, get, key, record, TableName } from "./store.mjs";
const partition = "caseLinks";
export const shareStore = {
  task: (id) => get("tasks", id),
  find: (id) => get(partition, id),
  async save(id, value, previous) {
    const item = record(partition, id, value, previous);
    item.Item.expiresAt = { N: String(value.expiresAt) };
    if (!previous) item.ConditionExpression = "attribute_not_exists(pk)";
    await db.send(new PutItemCommand(item));
  },
  async remove(id, previous) {
    await db.send(
      new DeleteItemCommand({
        TableName,
        Key: key(partition, id),
        ConditionExpression: "#d=:old",
        ExpressionAttributeNames: { "#d": "data" },
        ExpressionAttributeValues: { ":old": { S: JSON.stringify(previous) } },
      }),
    );
  },
};
