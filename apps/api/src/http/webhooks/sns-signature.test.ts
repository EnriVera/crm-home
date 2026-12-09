import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  canonicalString,
  isAmazonHttpsUrl,
  parseSnsEnvelope,
  verifySnsSignature,
  type SnsEnvelope,
} from "./sns-signature";

/**
 * La firma del sobre de SNS (S4 de `odd/tasks/email-queue-ses.md`).
 *
 * Sin esta verificación el endpoint es un relay abierto: cualquiera que
 * sepa la URL puede escribir en `emse_delivery`. Por eso la URL del
 * certificado tiene que ser HTTPS de amazonaws.com y la firma tiene que
 * cuadrar con la cadena canónica.
 */

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const CERTIFICATE = publicKey.export({ type: "spki", format: "pem" }) as string;

const NOTIFICATION: SnsEnvelope = {
  Type: "Notification",
  MessageId: "sns-1",
  TopicArn: "arn:aws:sns:us-east-1:123456789012:ses",
  Timestamp: "2026-01-01T00:00:00.000Z",
  Message: '{"eventType":"Delivery"}',
  SignatureVersion: "1",
  Signature: "",
  SigningCertURL:
    "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem",
};

function signed(envelope: SnsEnvelope, algorithm: "sha1" | "sha256" = "sha1"): SnsEnvelope {
  const signature = sign(
    algorithm,
    Buffer.from(canonicalString(envelope), "utf8"),
    privateKey,
  ).toString("base64");
  return { ...envelope, Signature: signature };
}

describe("canonicalString", () => {
  test("la cadena canónica de una notificación", () => {
    expect(canonicalString(NOTIFICATION)).toBe(
      [
        "Message",
        '{"eventType":"Delivery"}',
        "MessageId",
        "sns-1",
        "Timestamp",
        "2026-01-01T00:00:00.000Z",
        "TopicArn",
        "arn:aws:sns:us-east-1:123456789012:ses",
        "Type",
        "Notification",
      ].join("\n"),
    );
  });

  test("la notificación con Subject lo incluye entre MessageId y Timestamp", () => {
    expect(canonicalString({ ...NOTIFICATION, Subject: "Reporte" })).toBe(
      [
        "Message",
        '{"eventType":"Delivery"}',
        "MessageId",
        "sns-1",
        "Subject",
        "Reporte",
        "Timestamp",
        "2026-01-01T00:00:00.000Z",
        "TopicArn",
        "arn:aws:sns:us-east-1:123456789012:ses",
        "Type",
        "Notification",
      ].join("\n"),
    );
  });

  test("la cadena canónica de una confirmación de suscripción", () => {
    expect(
      canonicalString({
        ...NOTIFICATION,
        Type: "SubscriptionConfirmation",
        SubscribeURL: "https://sns.us-east-1.amazonaws.com/?Action=Confirm",
        Token: "token-1",
      }),
    ).toBe(
      [
        "Message",
        '{"eventType":"Delivery"}',
        "MessageId",
        "sns-1",
        "SubscribeURL",
        "https://sns.us-east-1.amazonaws.com/?Action=Confirm",
        "Timestamp",
        "2026-01-01T00:00:00.000Z",
        "Token",
        "token-1",
        "TopicArn",
        "arn:aws:sns:us-east-1:123456789012:ses",
        "Type",
        "SubscriptionConfirmation",
      ].join("\n"),
    );
  });
});

describe("isAmazonHttpsUrl", () => {
  test("acepta la URL de un certificado de SNS", () => {
    expect(
      isAmazonHttpsUrl(
        "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem",
      ),
    ).toBe(true);
  });

  test("rechaza un host que solo parece de amazonaws", () => {
    expect(
      isAmazonHttpsUrl(
        "https://sns.us-east-1.amazonaws.com.evil.test/cert.pem",
      ),
    ).toBe(false);
  });

  test("rechaza http y los hosts que no son de amazonaws", () => {
    expect(
      isAmazonHttpsUrl(
        "http://sns.us-east-1.amazonaws.com/SimpleNotificationService.pem",
      ),
    ).toBe(false);
    expect(isAmazonHttpsUrl("https://evil.test/cert.pem")).toBe(false);
    expect(isAmazonHttpsUrl("no-es-una-url")).toBe(false);
  });
});

describe("verifySnsSignature", () => {
  test("acepta un sobre firmado con SHA1", async () => {
    const envelope = signed(NOTIFICATION);

    const verified = await verifySnsSignature(envelope, {
      resolveCertificate: async () => CERTIFICATE,
    });

    expect(verified).toBe(true);
  });

  test("acepta un sobre firmado con SHA256 (versión 2)", async () => {
    const envelope = signed(
      { ...NOTIFICATION, SignatureVersion: "2" },
      "sha256",
    );

    const verified = await verifySnsSignature(envelope, {
      resolveCertificate: async () => CERTIFICATE,
    });

    expect(verified).toBe(true);
  });

  test("rechaza un sobre con la firma alterada", async () => {
    const envelope = signed(NOTIFICATION);

    const verified = await verifySnsSignature(
      { ...envelope, Message: '{"eventType":"Bounce"}' },
      { resolveCertificate: async () => CERTIFICATE },
    );

    expect(verified).toBe(false);
  });

  test("rechaza un certificado que no viene de amazonaws", async () => {
    const envelope = signed(NOTIFICATION);

    const verified = await verifySnsSignature(
      {
        ...envelope,
        SigningCertURL: "https://evil.test/cert.pem",
      },
      { resolveCertificate: async () => CERTIFICATE },
    );

    expect(verified).toBe(false);
  });

  test("rechaza una versión de firma desconocida", async () => {
    const envelope = signed(NOTIFICATION);

    const verified = await verifySnsSignature(
      { ...envelope, SignatureVersion: "3" },
      { resolveCertificate: async () => CERTIFICATE },
    );

    expect(verified).toBe(false);
  });
});

describe("parseSnsEnvelope", () => {
  test("lee el sobre del cuerpo", () => {
    const envelope = parseSnsEnvelope(JSON.stringify(NOTIFICATION));

    expect(envelope?.Type).toBe("Notification");
    expect(envelope?.MessageId).toBe("sns-1");
  });

  test("devuelve undefined si el cuerpo no es un sobre", () => {
    expect(parseSnsEnvelope("no es json")).toBeUndefined();
    expect(parseSnsEnvelope("{}")).toBeUndefined();
  });
});
