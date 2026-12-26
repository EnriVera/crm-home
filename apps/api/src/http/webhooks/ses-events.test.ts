import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { H3 } from "h3";
import { canonicalString, type SnsEnvelope } from "./sns-signature";
import { createSesEventsHandler } from "./ses-events";

/**
 * El endpoint que recibe los eventos de SES (S4 de
 * `odd/tasks/email-queue-ses.md`).
 *
 * El endpoint SOLO registra: no reenvía nada y una demora del proveedor no
 * devuelve la fila a la cola. Y no es un relay abierto: sin firma válida no
 * cambia nada.
 */

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const CERTIFICATE = publicKey.export({ type: "spki", format: "pem" }) as string;

const TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:ses";
const SIGNING_CERT_URL =
  "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem";

function envelopeFor(overrides: Partial<SnsEnvelope> = {}): SnsEnvelope {
  const envelope: SnsEnvelope = {
    Type: "Notification",
    MessageId: "sns-1",
    TopicArn: TOPIC_ARN,
    Timestamp: "2026-01-01T00:00:00.000Z",
    Message: JSON.stringify({
      eventType: "Delivery",
      mail: {
        messageId: "ses-message-1",
        timestamp: "2026-01-01T00:00:00.000Z",
        destination: ["user@example.com"],
        commonHeaders: { subject: "Tu código de acceso" },
      },
    }),
    SignatureVersion: "1",
    Signature: "",
    SigningCertURL: SIGNING_CERT_URL,
    ...overrides,
  };
  envelope.Signature = sign(
    "sha1",
    Buffer.from(canonicalString(envelope), "utf8"),
    privateKey,
  ).toString("base64");
  return envelope;
}

function sesEvent(eventType: string, messageId = "ses-message-1") {
  return JSON.stringify({
    eventType,
    mail: {
      messageId,
      timestamp: "2026-01-01T00:00:00.000Z",
      destination: ["user@example.com"],
      commonHeaders: { subject: "Tu código de acceso" },
    },
  });
}

interface Recorder {
  outcomes: Array<{ providerRef: string; delivery: string }>;
  /** Cuántas veces se pidió anotar el evento. */
  calls: number;
  recordDeliveryOutcome(outcome: {
    providerRef: string;
    delivery: string;
  }): Promise<boolean>;
}

function makeRecorder(matched = true): Recorder {
  const outcomes: Array<{ providerRef: string; delivery: string }> = [];
  return {
    outcomes,
    calls: 0,
    async recordDeliveryOutcome(outcome) {
      this.calls += 1;
      outcomes.push(outcome);
      return matched;
    },
  };
}

interface Harness {
  app: H3;
  recorder: Recorder;
  logs: Array<{ message: string; context?: Record<string, unknown> }>;
  visited: string[];
}

function makeHarness(
  options: {
    envelope?: SnsEnvelope;
    expectedTopicArn?: string;
    /** Si la fila del evento existe o no. */
    matched?: boolean;
  } = {},
): Harness {
  const recorder = makeRecorder(options.matched ?? true);
  const logs: Harness["logs"] = [];
  const visited: string[] = [];
  const app = new H3();
  app.post(
    "/webhooks/ses",
    createSesEventsHandler({
      recorder,
      logger: {
        warn: (message, context) => logs.push({ message, context }),
        error: (message, context) => logs.push({ message, context }),
      },
      resolveCertificate: async () => CERTIFICATE,
      fetchUrl: async (url) => {
        visited.push(url);
        return { ok: true, status: 200 };
      },
      expectedTopicArn: options.expectedTopicArn ?? TOPIC_ARN,
    }),
  );
  return { app, recorder, logs, visited };
}

async function post(
  harness: Harness,
  envelope: SnsEnvelope,
): Promise<Response> {
  return harness.app.fetch(
    new Request("http://localhost/webhooks/ses", {
      method: "POST",
      body: JSON.stringify(envelope),
    }),
  );
}

describe("el endpoint de eventos de SES", () => {
  test("un sobre sin firma válida no cambia nada", async () => {
    const harness = makeHarness();
    const envelope = envelopeFor();
    envelope.Signature = "Zm9ybmdl";

    const response = await post(harness, envelope);

    expect(response.status).toBe(403);
    expect(harness.recorder.outcomes).toEqual([]);
  });

  test("un sobre de otro topic no cambia nada", async () => {
    const harness = makeHarness({ expectedTopicArn: TOPIC_ARN });

    const response = await post(
      harness,
      envelopeFor({ TopicArn: "arn:aws:sns:us-east-1:123456789012:otro" }),
    );

    expect(response.status).toBe(403);
    expect(harness.recorder.outcomes).toEqual([]);
  });

  test("sin topic configurado el endpoint no acepta nada", async () => {
    const harness = makeHarness({ expectedTopicArn: "" });

    const response = await post(harness, envelopeFor());

    expect(response.status).toBe(403);
    expect(harness.recorder.outcomes).toEqual([]);
  });

  test("un evento que no encuentra su fila responde 5xx y no se marca como visto", async () => {
    const harness = makeHarness({ matched: false });
    const envelope = envelopeFor({ Message: sesEvent("Delivery") });

    const first = await post(harness, envelope);
    const second = await post(harness, envelope);

    // 5xx: SNS reintenta y el evento no se pierde.
    expect(first.status).toBe(503);
    expect(second.status).toBe(503);
    // No se marca como visto: el reintento vuelve a intentarlo.
    expect(harness.recorder.calls).toBe(2);
  });

  test("un evento que encuentra su fila se anota una sola vez", async () => {
    const harness = makeHarness({ matched: true });
    const envelope = envelopeFor({ Message: sesEvent("Delivery") });

    const first = await post(harness, envelope);
    const second = await post(harness, envelope);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(harness.recorder.calls).toBe(1);
  });

  test("una suscripción confirmada responde 200 y visita el SubscribeURL", async () => {
    const harness = makeHarness();
    const subscribeUrl =
      "https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription";

    const response = await post(
      harness,
      envelopeFor({
        Type: "SubscriptionConfirmation",
        SubscribeURL: subscribeUrl,
        Token: "token-1",
      }),
    );

    expect(response.status).toBe(200);
    expect(harness.visited).toEqual([subscribeUrl]);
    expect(harness.recorder.outcomes).toEqual([]);
  });

  test("una baja de suscripción se ignora", async () => {
    const harness = makeHarness();

    const response = await post(
      harness,
      envelopeFor({
        Type: "UnsubscribeConfirmation",
        SubscribeURL: "https://sns.us-east-1.amazonaws.com/?Action=Confirm",
        Token: "token-1",
      }),
    );

    expect(response.status).toBe(200);
    expect(harness.recorder.outcomes).toEqual([]);
  });

  test("una entrega anota delivered en la fila del MessageId de SES", async () => {
    const harness = makeHarness();

    const response = await post(
      harness,
      envelopeFor({ Message: sesEvent("Delivery") }),
    );

    expect(response.status).toBe(200);
    expect(harness.recorder.outcomes).toEqual([
      { providerRef: "ses-message-1", delivery: "delivered" },
    ]);
  });

  test("cada eventType se traduce a su vocabulario", async () => {
    const cases: Array<[string, string]> = [
      ["Delivery", "delivered"],
      ["DeliveryDelay", "delayed"],
      ["Bounce", "undeliverable"],
      ["Reject", "undeliverable"],
      ["Complaint", "complaint"],
      ["Rendering Failure", "failed"],
    ];

    for (const [eventType, delivery] of cases) {
      const harness = makeHarness();

      const response = await post(
        harness,
        envelopeFor({ Message: sesEvent(eventType) }),
      );

      expect(response.status).toBe(200);
      expect(harness.recorder.outcomes).toEqual([
        { providerRef: "ses-message-1", delivery },
      ]);
    }
  });

  test("un eventType que no está en el vocabulario no se anota", async () => {
    const harness = makeHarness();

    const response = await post(
      harness,
      envelopeFor({ Message: sesEvent("Send") }),
    );

    expect(response.status).toBe(200);
    expect(harness.recorder.outcomes).toEqual([]);
  });

  test("el mismo evento repetido se anota una sola vez", async () => {
    const harness = makeHarness();
    const envelope = envelopeFor({ Message: sesEvent("Delivery") });

    await post(harness, envelope);
    await post(harness, envelope);

    expect(harness.recorder.outcomes).toHaveLength(1);
  });

  test("un evento distinto del mismo mensaje sí se anota", async () => {
    const harness = makeHarness();

    await post(harness, envelopeFor({ Message: sesEvent("Delivery") }));
    await post(harness, envelopeFor({ Message: sesEvent("Complaint") }));

    expect(harness.recorder.outcomes).toHaveLength(2);
  });

  test("nada del log lleva el destinatario, el asunto ni el cuerpo", async () => {
    const harness = makeHarness();

    await post(harness, envelopeFor({ Message: sesEvent("Delivery") }));

    const logged = JSON.stringify(harness.logs);
    expect(logged).not.toContain("user@example.com");
    expect(logged).not.toContain("Tu código de acceso");
  });
});
