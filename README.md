# musup-firestore-pump

Google Cloud Function that consumes Pub/Sub messages containing normalized WhatsApp events and stores them in Google Firestore.

## Overview

This project exposes the `saveWhatsappMessage` function, which:

- receives a Pub/Sub-triggered event
- decodes the Base64 message body
- parses and validates the JSON payload
- normalizes key fields
- writes the message to Firestore using a deterministic document ID

The function is designed for a WhatsApp ingestion pipeline where incoming messages are published to a Pub/Sub topic and persisted for later querying or downstream processing.

## What the function stores

For each valid message, the function writes a document to the configured Firestore collection with fields such as:

- message metadata (`messageId`, `chatJid`, `senderJid`, `fromMe`)
- source metadata (`schemaVersion`, `source`)
- message content (`messageType`, `text`)
- timestamps (`timestamp`, `messageDateUtc`, `messageDate`, `receivedAt`)
- Pub/Sub metadata (`pubsubMessageId`, `pubsubPublishTime`)

The Firestore document ID is derived from:

`<chatJid>_<messageId>`

Invalid Firestore document ID characters are sanitized before the document is written.

## Requirements

- Node.js
- Google Cloud SDK (`gcloud`) for deployment
- Access to a Google Cloud project with:
  - Pub/Sub enabled
  - Firestore enabled
  - permissions to deploy Cloud Functions and write to Firestore

## Installation

```bash
npm install
```

## Configuration

The function reads the following environment variables:

| Variable | Description | Default |
| --- | --- | --- |
| `GCP_PROJECT_ID` | Google Cloud project ID used by the Firestore client | `mas-home` |
| `FIRESTORE_DATABASE_ID` | Firestore database ID | `mas-home` |
| `COLLECTION_NAME` | Firestore collection where messages are stored | `whatsapp_messages` |

## Expected payload

The Pub/Sub message body must be Base64-encoded JSON. The decoded JSON must contain the following required fields:

- `schemaVersion`
- `source`
- `messageId`
- `chatJid`
- `timestamp`
- `messageType`

Validation rules currently enforced by the function:

- `source` must be `whatsapp`
- `timestamp` must be a number representing Unix time in seconds
- required fields cannot be empty, `null`, or `undefined`

Example decoded payload:

```json
{
  "schemaVersion": "1.0",
  "source": "whatsapp",
  "messageId": "wamid.HBgMNTU1MTIzNDU2Nzg5FQIAEhggRkZGRkZGRkZGRkZGRkY=",
  "chatJid": "555123456789@c.us",
  "senderJid": "555123456789@c.us",
  "fromMe": false,
  "timestamp": 1712345678,
  "messageType": "text",
  "text": "Hello from WhatsApp"
}
```

## Supported event envelopes

The implementation currently accepts multiple Pub/Sub-style event shapes, including:

- CloudEvent Gen 2 envelopes
- direct Pub/Sub-style payloads
- buffer-backed message data
- HTTP push-style envelopes containing a `message` object

## Local development

Start the Functions Framework with the configured target:

```bash
npm start
```

Current start script:

```bash
functions-framework --target=saveWhatsappMessage
```

Before running locally, set any required environment variables for your Firestore project and database.

## Deployment

Deploy the function to Google Cloud Functions Gen 2:

```bash
gcloud functions deploy musup-firestore-pump --gen2 --runtime=nodejs22 --region=us-central1 --source=. --entry-point=saveWhatsappMessage --trigger-topic=musup.whatsapp.message-received --set-env-vars=GCP_PROJECT_ID=mas-home,FIRESTORE_DATABASE_ID=mas-home,COLLECTION_NAME=whatsapp_messages --memory=256Mi --timeout=60s --max-instances=1 --project=mas-home
```

## Project structure

```text
.
├── index.js       # Cloud Function implementation
├── package.json   # Node.js package manifest and scripts
└── README.md      # Project documentation
```

## Implementation notes

- The Firestore client is initialized once at module load time.
- Messages are written with `merge: true`, so repeated deliveries update the same document instead of creating duplicates.
- The message timestamp is stored both as a raw Unix value and as Firestore/date-friendly representations.

## Entry point

- Exported function: `saveWhatsappMessage`
- Runtime: `nodejs22`
- Trigger topic: `musup.whatsapp.message-received`

## Future improvements

Potential enhancements for this project:

- add automated tests for payload parsing and validation
- document local event replay examples
- add linting and formatting scripts
- add CI validation for deployment readiness
