import {
  assess,
  scenario,
  stages,
  inbound,
  outgoing,
  type Trip,
} from "./rail.ts";
import { randomUUID, createHash } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  DeleteCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
const TableName = process.env.TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const local = new Map<string, Watch>();

type Watch = {
  id: string;
  trip: Trip;
  at: number;
  step: number;
  expires: number;
  done: boolean;
  notified: boolean;
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
async function save(item: Watch, prev?: number) {
  if (!TableName) {
    local.set(item.id, item);
    return;
  }
  await db.send(
    new PutCommand({
      TableName,
      Item: item,
      ...(prev === undefined
        ? {}
        : {
            ConditionExpression: "#s = :old",
            ExpressionAttributeNames: { "#s": "step" },
            ExpressionAttributeValues: { ":old": prev },
          }),
    }),
  );
}
async function advance(w: Watch) {
  if (w.done || Date.now() - w.at < 50000 || w.expires <= Date.now() / 1000)
    return w;
  const step = w.step + 1,
    trip = scenario(w.trip, stages[step]),
    at = Date.now();
  const notify = !w.notified && assess(trip).state === "High";
  const updated = {
    ...w,
    step,
    trip,
    at,
    done: step === stages.length - 1,
    notified: w.notified || notify,
  };
  try {
    await save(updated, w.step);
  } catch (e: any) {
    if (e.name === "ConditionalCheckFailedException") return;
    throw e;
  }
  if (notify && process.env.TOPIC) {
    // Only an anonymous simulation signal to an operator-controlled topic.
    await new SNSClient({}).send(
      new PublishCommand({
        TopicArn: process.env.TOPIC,
        Message:
          "FogRoute simulation reached high connection risk. No passenger information included.",
      }),
    );
  }
  return updated;
}
export async function monitor() {
  let key: Record<string, any> | undefined;
  do {
    const batch = await db.send(
      new ScanCommand({
        TableName,
        Limit: 40,
        ExclusiveStartKey: key,
        FilterExpression: "done = :n AND expires > :t",
        ExpressionAttributeValues: {
          ":n": false,
          ":t": Math.floor(Date.now() / 1000),
        },
      }),
    );
    await Promise.all((batch.Items || []).map((w) => advance(w as Watch)));
    key = batch.LastEvaluatedKey;
  } while (key);
}
function json(value: unknown, statusCode = 200) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
    body: JSON.stringify(value),
  };
}
export async function api(
  path: string,
  method: string,
  token: string,
  body: string,
) {
  if (path === "/api/trains" && method === "GET")
    return json({ mode: "demo", inbound, outgoing });
  if (method === "POST" && ["/api/watch", "/api/assess"].includes(path)) {
    let t: Trip;
    try {
      const { first, next, walk, date, delay, hold, mode } = JSON.parse(body);
      t = { first, next, walk, date, delay, hold, mode };
      const result = assess(t);
      if (path === "/api/assess") return json({ ...result, mode: "demo" });
    } catch {
      return json({ error: "Invalid journey" }, 422);
    }
    const secret = randomUUID(),
      at = Date.now(),
      trip = scenario(t, stages[0]);
    if (!TableName)
      for (const [k, v] of local)
        if (v.expires < Date.now() / 1000) local.delete(k);
    await save({
      id: hash(secret),
      at,
      trip,
      step: 0,
      done: false,
      notified: false,
      expires: Math.floor(at / 1000) + 1800,
    });
    return json({ token: secret, at, trip }, 201);
  }
  if (path === "/api/watch" && token) {
    const id = hash(token);
    if (method === "DELETE") {
      if (TableName)
        await db.send(new DeleteCommand({ TableName, Key: { id } }));
      else local.delete(id);
      return json({ stopped: true });
    }
    if (method === "GET") {
      const w = TableName
        ? ((
            await db.send(
              new GetCommand({ TableName, Key: { id }, ConsistentRead: true }),
            )
          ).Item as Watch)
        : local.get(id);
      if (w && w.expires > Date.now() / 1000)
        return json(TableName ? w : await advance(w));
    }
  }
  return json({ error: "Not found" }, 404);
}
declare const FILES: Record<string, string>;
export async function handler(event: any) {
  if (event.source === "aws.events") return monitor();
  const path = event.rawPath ?? event.path,
    method = event.requestContext.http?.method ?? event.httpMethod;
  if (method === "GET" && Object.hasOwn(FILES, path)) {
    return {
      statusCode: 200,
      isBase64Encoded: true,
      body: FILES[path],
      headers: {
        "content-type":
          path === "/"
            ? "text/html; charset=utf-8"
            : path.endsWith(".css")
              ? "text/css"
              : "text/javascript",
        "x-content-type-options": "nosniff",
        "cache-control": path === "/" ? "no-store" : "public,max-age=86400",
      },
    };
  }
  return api(
    path,
    method,
    (event.headers?.authorization ?? event.headers?.Authorization)?.replace(
      /^Bearer /,
      "",
    ) || "",
    event.body || "",
  );
}
