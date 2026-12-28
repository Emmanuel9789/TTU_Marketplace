let webpush;
const crypto = require("node:crypto");

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");

const {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  DeleteCommand
} = require("@aws-sdk/lib-dynamodb");

const { unmarshall } = require("@aws-sdk/util-dynamodb");

const {
  SSMClient,
  GetParameterCommand
} = require("@aws-sdk/client-ssm");

const {
  CognitoIdentityProviderClient,
  AdminGetUserCommand
} = require("@aws-sdk/client-cognito-identity-provider");

const db = DynamoDBDocumentClient.from(
  new DynamoDBClient({ maxAttempts: 2 })
);

const ssm = new SSMClient({ maxAttempts: 2 });
const cognito = new CognitoIdentityProviderClient({ maxAttempts: 2 });

const PUSH_TABLE = process.env.PUSH_TABLE_NAME;
const CHAT_TABLE = process.env.CHAT_TABLE_NAME;
const ADMIN_TABLE = process.env.ADMIN_TABLE_NAME;

let vapidDetails;


async function getItem(table, key) {
  const result = await db.send(new GetCommand({
    TableName: table,
    Key: key,
    ConsistentRead: true
  }));

  return result.Item;
}


async function getVapidDetails() {
  if (vapidDetails) {
    return vapidDetails;
  }

  const [publicKey, privateKey] = await Promise.all([
    ssm.send(new GetParameterCommand({
      Name: process.env.VAPID_PUBLIC_PARAMETER
    })),

    ssm.send(new GetParameterCommand({
      Name: process.env.VAPID_PRIVATE_PARAMETER,
      WithDecryption: true
    }))
  ]);

  vapidDetails = {
    subject: process.env.VAPID_SUBJECT,
    publicKey: publicKey.Parameter.Value,
    privateKey: privateKey.Parameter.Value
  };

  return vapidDetails;
}


function validUserId(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}


function validEndpoint(endpoint) {
  if (
    typeof endpoint !== "string" ||
    endpoint.length > 2048
  ) {
    return false;
  }

  try {
    const url = new URL(endpoint);

    if (
      url.protocol !== "https:" ||
      endpoint !== `https://${url.hostname}${url.pathname}`
    ) {
      return false;
    }

    const patterns = {
      "fcm.googleapis.com":
        /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_.:=\-]+$/,

      "updates.push.services.mozilla.com":
        /^\/wpush\/v[12]\/[A-Za-z0-9_.:=\-]+$/,

      "web.push.apple.com":
        /^\/[A-Za-z0-9_.:=\-]+$/
    };

    return Boolean(
      patterns[url.hostname]?.test(url.pathname)
    );

  } catch {
    return false;
  }
}


function validSubscription(item) {
  if (!validEndpoint(item.endpoint)) {
    return false;
  }

  if (
    !/^[A-Za-z0-9_-]+$/.test(item.p256dh || "") ||
    !/^[A-Za-z0-9_-]+$/.test(item.auth || "")
  ) {
    return false;
  }

  const key = Buffer.from(item.p256dh, "base64url");
  const auth = Buffer.from(item.auth, "base64url");

  if (key.length !== 65 || key[0] !== 4 || auth.length !== 16) {
    return false;
  }

  const hash = crypto
    .createHash("sha256")
    .update(item.endpoint)
    .digest("hex");

  return hash === item.endpoint_hash;
}


function isSuspended(item) {
  return Boolean(
    item?.suspended &&
    (
      !item.until ||
      Number(item.until) > Math.floor(Date.now() / 1000)
    )
  );
}


async function verifiedMember(userId) {
  try {
    const user = await cognito.send(new AdminGetUserCommand({
      UserPoolId: process.env.USER_POOL_ID,
      Username: userId
    }));

    const attributes = Object.fromEntries(
      (user.UserAttributes || []).map(attribute => [
        attribute.Name,
        attribute.Value
      ])
    );

    return (
      user.Enabled === true &&
      user.UserStatus === "CONFIRMED" &&
      attributes.sub === userId &&
      attributes.email_verified === "true" &&
      /^[^\s@]+@ttu\.edu$/i.test(attributes.email || "")
    );

  } catch (error) {
    if (error.name === "UserNotFoundException") {
      return false;
    }

    throw error;
  }
}


async function deliveryAllowed(userId, senderId, notification) {
  const [
    preferences,
    recipientState,
    senderState,
    recipientBlock,
    senderBlock,
    current
  ] = await Promise.all([

    getItem(CHAT_TABLE, {
      pk: `U#${userId}`,
      sk: "NOTIFICATION_PREFS"
    }),

    getItem(ADMIN_TABLE, {
      pk: `USER#${userId}`,
      sk: "STATE"
    }),

    getItem(ADMIN_TABLE, {
      pk: `USER#${senderId}`,
      sk: "STATE"
    }),

    getItem(CHAT_TABLE, {
      pk: `U#${userId}`,
      sk: `BLOCK#${senderId}`
    }),

    getItem(CHAT_TABLE, {
      pk: `U#${senderId}`,
      sk: `BLOCK#${userId}`
    }),

    getItem(CHAT_TABLE, {
      pk: notification.pk,
      sk: notification.sk
    })
  ]);

  if (
    preferences?.messages !== undefined &&
    preferences.messages !== true
  ) {
    return false;
  }

  if (
    isSuspended(recipientState) ||
    isSuspended(senderState) ||
    recipientBlock ||
    senderBlock
  ) {
    return false;
  }

  if (
    !current ||
    current.read !== false ||
    current.createdAt !== notification.createdAt ||
    current.peer !== senderId
  ) {
    return false;
  }

  return verifiedMember(userId);
}


function subscriptionTime(item) {
  return Number(
    item.updated_at_ms ??
    Number(item.updated_at || 0) * 1000
  );
}


async function getSubscriptions(userId, messageTime) {
  const subscriptions = [];

  const query = {
    TableName: PUSH_TABLE,
    IndexName: "user-id-index",
    KeyConditionExpression: "user_id = :user",
    ExpressionAttributeValues: {
      ":user": userId
    },
    Limit: 32
  };

  const marker = await getItem(PUSH_TABLE, {
    endpoint_hash: `REVOKE#${userId}`
  });

  const revokedAt = Number(marker?.revoked_at_ms || 0);

  let checked = 0;

  do {
    const result = await db.send(new QueryCommand(query));

    for (const entry of result.Items || []) {
      if (checked >= 64 || subscriptions.length >= 8) {
        return subscriptions;
      }

      checked++;

      const item = await getItem(PUSH_TABLE, {
        endpoint_hash: entry.endpoint_hash
      });

      if (!item || item.user_id !== userId) {
        continue;
      }

      const updated = subscriptionTime(item);

      if (
        updated <= revokedAt ||
        updated > messageTime ||
        !validSubscription(item)
      ) {
        continue;
      }

      subscriptions.push(item);
    }

    query.ExclusiveStartKey = result.LastEvaluatedKey;

  } while (query.ExclusiveStartKey && checked < 64);

  return subscriptions;
}


async function deleteExpiredSubscription(item) {
  const values = {
    ":user": item.user_id,
    ":updated": item.updated_at
  };

  let condition =
    "user_id = :user AND updated_at = :updated";

  if (item.updated_at_ms !== undefined) {
    condition += " AND updated_at_ms = :stamp";
    values[":stamp"] = item.updated_at_ms;
  } else {
    condition += " AND attribute_not_exists(updated_at_ms)";
  }

  try {
    await db.send(new DeleteCommand({
      TableName: PUSH_TABLE,
      Key: {
        endpoint_hash: item.endpoint_hash
      },
      ConditionExpression: condition,
      ExpressionAttributeValues: values
    }));

  } catch (error) {
    if (error.name !== "ConditionalCheckFailedException") {
      throw error;
    }
  }
}


async function sendNotification(item, vapid, messageTime) {
  const [current, marker] = await Promise.all([
    getItem(PUSH_TABLE, {
      endpoint_hash: item.endpoint_hash
    }),

    getItem(PUSH_TABLE, {
      endpoint_hash: `REVOKE#${item.user_id}`
    })
  ]);

  if (
    !current ||
    current.user_id !== item.user_id ||
    subscriptionTime(current) !== subscriptionTime(item) ||
    subscriptionTime(current) <= Number(marker?.revoked_at_ms || 0) ||
    subscriptionTime(current) > messageTime ||
    !validSubscription(current)
  ) {
    return;
  }

  try {
    await webpush.sendNotification(
      {
        endpoint: current.endpoint,
        keys: {
          p256dh: current.p256dh,
          auth: current.auth
        }
      },
      JSON.stringify({
        type: "new_message"
      }),
      {
        vapidDetails: vapid,
        TTL: 60,
        urgency: "normal",
        timeout: 5000,
        topic: "ttu-new-message"
      }
    );

    console.log("Push notification sent.");

  } catch (error) {
    const status = Number(error.statusCode || 0);

    if (status === 404 || status === 410) {
      await deleteExpiredSubscription(current);
      console.log("Expired subscription removed.");
      return;
    }

    console.warn("Push delivery status:", status);

    if (status === 0 || status === 429 || status >= 500) {
      throw new Error("Temporary push delivery failure.");
    }
  }
}


async function processRecord(record) {
  if (
    record.eventName !== "INSERT" &&
    record.eventName !== "MODIFY"
  ) {
    return;
  }

  if (
    !record.eventSourceARN?.includes(
      `:table/${CHAT_TABLE}/stream/`
    ) ||
    !record.dynamodb?.NewImage
  ) {
    return;
  }

  const item = unmarshall(record.dynamodb.NewImage);

  if (
    typeof item.pk !== "string" ||
    !item.pk.startsWith("U#") ||
    typeof item.sk !== "string" ||
    !/^N#[0-9a-f]{64}$/.test(item.sk) ||
    item.read !== false
  ) {
    return;
  }

  const userId = item.pk.slice(2);
  const senderId = item.peer;

  if (
    !validUserId(userId) ||
    !validUserId(senderId) ||
    userId === senderId
  ) {
    return;
  }

  if (record.dynamodb.OldImage) {
    const previous = unmarshall(record.dynamodb.OldImage);

    if (previous.createdAt === item.createdAt) {
      return;
    }
  }

  const messageTime = Date.parse(item.createdAt);

  if (
    !Number.isFinite(messageTime) ||
    Date.now() - messageTime > 300000
  ) {
    return;
  }

  const subscriptions = await getSubscriptions(
    userId,
    messageTime
  );

  if (!subscriptions.length) {
    return;
  }

  if (!await deliveryAllowed(userId, senderId, item)) {
    return;
  }

  const vapid = await getVapidDetails();

  const results = await Promise.allSettled(
    subscriptions.map(subscription =>
      sendNotification(subscription, vapid, messageTime)
    )
  );

  if (results.some(result => result.status === "rejected")) {
    throw new Error("One or more push deliveries failed.");
  }
}


exports.handler = async function (event) {
  if (!webpush) {
    const library = await import("web-push");

    webpush = typeof library.sendNotification === "function"
      ? library
      : library.default;

    if (typeof webpush?.sendNotification !== "function") {
      throw new Error("Web Push library initialization failed.");
    }
  }

  for (const record of event.Records || []) {
    await processRecord(record);
  }

  return {
    processed: (event.Records || []).length
  };
};  