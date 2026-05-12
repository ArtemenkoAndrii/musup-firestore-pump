const { Firestore, FieldValue, Timestamp } = require("@google-cloud/firestore");

const PROJECT_ID = process.env.GCP_PROJECT_ID || "mas-home";
const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || "mas-home";
const COLLECTION_NAME = process.env.COLLECTION_NAME || "whatsapp_messages";

const db = new Firestore({
  projectId: PROJECT_ID,
  databaseId: DATABASE_ID,
});

function sanitizeFirestoreDocId(value) {
  return String(value)
    .replaceAll("/", "_")
    .replaceAll("\\", "_")
    .replaceAll("#", "_")
    .replaceAll("?", "_")
    .replaceAll("[", "_")
    .replaceAll("]", "_")
    .slice(0, 1400);
}

function extractPubSubMessage(cloudEvent) {
  // CloudEvent Gen2 format:
  // { data: { message: { data, messageId, publishTime } } }
  if (cloudEvent?.data?.message?.data) {
    return cloudEvent.data.message;
  }

  // Direct Pub/Sub background format:
  // { data, attributes, message_id, publish_time }
  if (typeof cloudEvent?.data === "string") {
    return cloudEvent;
  }

  // Direct Pub/Sub message where data is Buffer
  if (Buffer.isBuffer(cloudEvent?.data)) {
    return {
      ...cloudEvent,
      data: cloudEvent.data.toString("base64"),
    };
  }

  // HTTP push-style envelope:
  // { message: { data, messageId, publishTime } }
  if (cloudEvent?.message?.data) {
    return cloudEvent.message;
  }

  console.log("Unexpected event shape", {
    topLevelKeys: Object.keys(cloudEvent || {}),
    dataType: typeof cloudEvent?.data,
    dataKeys:
      cloudEvent?.data && typeof cloudEvent.data === "object"
        ? Object.keys(cloudEvent.data)
        : null,
  });

  throw new Error("Missing Pub/Sub message data");
}

function parsePubSubMessage(cloudEvent) {
  const pubsubMessage = extractPubSubMessage(cloudEvent);

  const rawJson = Buffer.from(pubsubMessage.data, "base64").toString("utf8");
  const payload = JSON.parse(rawJson);

  return {
    pubsubMessage,
    payload,
    rawJson,
  };
}

function validateWhatsappMessage(message) {
  const requiredFields = [
    "schemaVersion",
    "source",
    "messageId",
    "chatJid",
    "timestamp",
    "messageType",
  ];

  for (const field of requiredFields) {
    if (
      message[field] === undefined ||
      message[field] === null ||
      message[field] === ""
    ) {
      throw new Error(`Missing required field: ${field}`);
    }
  }

  if (message.source !== "whatsapp") {
    throw new Error(`Unsupported source: ${message.source}`);
  }

  if (typeof message.timestamp !== "number") {
    throw new Error("timestamp must be a number");
  }
}

function toDateFromUnixSeconds(timestamp) {
  return new Date(timestamp * 1000);
}

exports.saveWhatsappMessage = async (cloudEvent) => {
  const { pubsubMessage, payload } = parsePubSubMessage(cloudEvent);

  validateWhatsappMessage(payload);

  const docId = sanitizeFirestoreDocId(
    `${payload.chatJid}_${payload.messageId}`
  );

  const messageDate = toDateFromUnixSeconds(payload.timestamp);

  const document = {
    schemaVersion: payload.schemaVersion,
    source: payload.source,

    messageId: payload.messageId,
    chatJid: payload.chatJid,
    senderJid: payload.senderJid || null,
    fromMe: Boolean(payload.fromMe),

    timestamp: payload.timestamp,
    messageDateUtc: messageDate.toISOString(),
    messageDate: Timestamp.fromDate(messageDate),

    messageType: payload.messageType,
    text: payload.text || "",

    pubsubMessageId:
      pubsubMessage.messageId ||
      pubsubMessage.message_id ||
      pubsubMessage.id ||
      null,

    pubsubPublishTime:
      pubsubMessage.publishTime ||
      pubsubMessage.publish_time ||
      null,

    receivedAt: FieldValue.serverTimestamp(),
  };

  await db.collection(COLLECTION_NAME).doc(docId).set(document, {
    merge: true,
  });

  console.log("Saved WhatsApp message to Firestore", {
    docId,
    chatJid: payload.chatJid,
    messageId: payload.messageId,
    timestamp: payload.timestamp,
  });
};