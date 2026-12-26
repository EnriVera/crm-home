import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import {
  canonicalString,
  createCertificateResolver,
  isAmazonHttpsUrl,
  isSnsSigningCertUrl,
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

function signedWith(
  key: KeyObject,
  envelope: SnsEnvelope,
  algorithm: "sha1" | "sha256" = "sha1",
): SnsEnvelope {
  const signature = sign(
    algorithm,
    Buffer.from(canonicalString(envelope), "utf8"),
    key,
  ).toString("base64");
  return { ...envelope, Signature: signature };
}

function signed(envelope: SnsEnvelope, algorithm: "sha1" | "sha256" = "sha1"): SnsEnvelope {
  return signedWith(privateKey, envelope, algorithm);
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

  test("la notificación con Subject vacío lo incluye igual", () => {
    expect(canonicalString({ ...NOTIFICATION, Subject: "" })).toBe(
      [
        "Message",
        '{"eventType":"Delivery"}',
        "MessageId",
        "sns-1",
        "Subject",
        "",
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

describe("isSnsSigningCertUrl", () => {
  test("acepta el host que usa SNS", () => {
    expect(
      isSnsSigningCertUrl(
        "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem",
      ),
    ).toBe(true);
    expect(
      isSnsSigningCertUrl(
        "https://sns.eu-central-1.amazonaws.com/SimpleNotificationService-abc.pem",
      ),
    ).toBe(true);
  });

  test("rechaza un bucket de S3 y cualquier otro host de amazonaws", () => {
    expect(
      isSnsSigningCertUrl("https://attacker-bucket.s3.amazonaws.com/cert.pem"),
    ).toBe(false);
    expect(
      isSnsSigningCertUrl(
        "https://sns.us-east-1.amazonaws.com.evil.test/cert.pem",
      ),
    ).toBe(false);
    expect(isSnsSigningCertUrl("https://evil.test/cert.pem")).toBe(false);
    expect(isSnsSigningCertUrl("no-es-una-url")).toBe(false);
  });

  test("rechaza http, las credenciales en la URL y los puertos raros", () => {
    expect(
      isSnsSigningCertUrl(
        "http://sns.us-east-1.amazonaws.com/SimpleNotificationService.pem",
      ),
    ).toBe(false);
    expect(
      isSnsSigningCertUrl(
        "https://user:pass@sns.us-east-1.amazonaws.com/cert.pem",
      ),
    ).toBe(false);
    expect(
      isSnsSigningCertUrl(
        "https://sns.us-east-1.amazonaws.com:8443/cert.pem",
      ),
    ).toBe(false);
  });
  test("rechaza los intentos de bypass que probó la verificación", () => {
    // El host tiene que ser sns.<region>.amazonaws.com exacto: ni la
    // credencial como host, ni un subdominio de subdominio, ni un punto
    // final, ni un host en punycode pasan.
    expect(
      isSnsSigningCertUrl(
        "https://sns.us-east-1.amazonaws.com@evil.test/cert.pem",
      ),
    ).toBe(false);
    expect(
      isSnsSigningCertUrl("https://sns.us-east-1.foo.amazonaws.com/cert.pem"),
    ).toBe(false);
    expect(
      isSnsSigningCertUrl("https://sns.us-east-1.amazonaws.com./cert.pem"),
    ).toBe(false);
    expect(
      isSnsSigningCertUrl("https://xn--sns-3xd.amazonaws.com/cert.pem"),
    ).toBe(false);
  });

  test("acepta el mismo host en mayúsculas: la URL lo normaliza", () => {
    expect(
      isSnsSigningCertUrl("https://SNS.US-EAST-1.AMAZONAWS.COM/cert.pem"),
    ).toBe(true);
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

  test("un certificado en un bucket de S3 no verifica, aunque la clave sea la del atacante", async () => {
    const attacker = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const attackerCertificate = attacker.publicKey.export({
      type: "spki",
      format: "pem",
    }) as string;
    const envelope = signedWith(attacker.privateKey, {
      ...NOTIFICATION,
      SigningCertURL: "https://attacker-bucket.s3.amazonaws.com/cert.pem",
    });

    let fetched = false;
    const verified = await verifySnsSignature(envelope, {
      resolveCertificate: async () => {
        fetched = true;
        return attackerCertificate;
      },
    });

    expect(verified).toBe(false);
    // El certificado ni se descarga: el host no es de SNS.
    expect(fetched).toBe(false);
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

describe("createCertificateResolver", () => {
  const URL_CERT = "https://sns.us-east-1.amazonaws.com/cert.pem";

  test("no sigue una redirección", async () => {
    let redirect: string | undefined;
    const resolver = createCertificateResolver({
      fetchImpl: async (_input, init) => {
        redirect = init?.redirect;
        return new Response(null, {
          status: 302,
          headers: { location: "https://evil.test/cert.pem" },
        });
      },
    });

    await expect(resolver(URL_CERT)).rejects.toThrow();
    expect(redirect).toBe("manual");
  });

  test("rechaza un cuerpo más grande que el tope", async () => {
    const resolver = createCertificateResolver({
      maxBytes: 16,
      fetchImpl: async () => new Response("P".repeat(1024)),
    });

    await expect(resolver(URL_CERT)).rejects.toThrow();
  });

  test("la descarga tiene timeout", async () => {
    const resolver = createCertificateResolver({
      timeoutMs: 10,
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    });

    await expect(resolver(URL_CERT)).rejects.toThrow();
  });

  test("el mismo certificado se descarga una sola vez", async () => {
    let calls = 0;
    const resolver = createCertificateResolver({
      fetchImpl: async () => {
        calls += 1;
        return new Response("PEM");
      },
    });

    await resolver(URL_CERT);
    await resolver(URL_CERT);

    expect(calls).toBe(1);
  });

  test("la cache está acotada: el certificado más viejo se vuelve a pedir", async () => {
    let calls = 0;
    const resolver = createCertificateResolver({
      maxEntries: 2,
      fetchImpl: async () => {
        calls += 1;
        return new Response("PEM");
      },
    });

    await resolver("https://sns.us-east-1.amazonaws.com/a.pem");
    await resolver("https://sns.us-east-1.amazonaws.com/b.pem");
    await resolver("https://sns.us-east-1.amazonaws.com/c.pem");
    expect(calls).toBe(3);

    await resolver("https://sns.us-east-1.amazonaws.com/a.pem");
    expect(calls).toBe(4);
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
