import { createPublicKey, verify as verifySignature } from "node:crypto";

/**
 * El sobre que SNS entrega al endpoint HTTPS (S4 de
 * `odd/tasks/email-queue-ses.md`).
 */
export interface SnsEnvelope {
  Type: string;
  MessageId: string;
  TopicArn: string;
  Timestamp: string;
  Message?: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
}

/**
 * Lee el sobre del cuerpo de la petición. Un cuerpo que no es un sobre no
 * se procesa: no hay nada que verificar.
 */
export function parseSnsEnvelope(raw: string): SnsEnvelope | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const envelope = parsed as Partial<SnsEnvelope>;
  if (
    typeof envelope.Type !== "string" ||
    typeof envelope.MessageId !== "string" ||
    typeof envelope.TopicArn !== "string" ||
    typeof envelope.Timestamp !== "string" ||
    typeof envelope.Signature !== "string" ||
    typeof envelope.SigningCertURL !== "string" ||
    typeof envelope.SignatureVersion !== "string"
  ) {
    return undefined;
  }
  return envelope as SnsEnvelope;
}

/**
 * Las URLs que SNS manda (el certificado de firma y el `SubscribeURL`) tienen
 * que venir de amazonaws.com por HTTPS: si no, cualquiera que controle la
 * URL puede firmar el sobre que quiera o confirmar una suscripción falsa.
 */
export function isAmazonHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" && parsed.hostname.endsWith(".amazonaws.com")
    );
  } catch {
    return false;
  }
}

/**
 * La cadena canónica que SNS firma. La firma es sobre esta cadena, no sobre
 * el JSON: por eso el orden de los campos es parte del protocolo.
 */
export function canonicalString(envelope: SnsEnvelope): string {
  const lines: string[] = [
    "Message",
    envelope.Message ?? "",
    "MessageId",
    envelope.MessageId,
  ];

  if (envelope.Type === "Notification") {
    if (envelope.Subject) lines.push("Subject", envelope.Subject);
    lines.push("Timestamp", envelope.Timestamp);
  } else {
    lines.push(
      "SubscribeURL",
      envelope.SubscribeURL ?? "",
      "Timestamp",
      envelope.Timestamp,
      "Token",
      envelope.Token ?? "",
    );
  }

  lines.push("TopicArn", envelope.TopicArn, "Type", envelope.Type);
  return lines.join("\n");
}

export interface VerifySnsSignatureDeps {
  /** Devuelve el PEM del certificado de firma. */
  resolveCertificate?: (url: string) => Promise<string>;
}

/**
 * Verifica la firma del sobre. Devolver `false` es lo mismo que no haber
 * recibido nada: el que llama tiene que dejar de cambiar el estado.
 */
export async function verifySnsSignature(
  envelope: SnsEnvelope,
  deps: VerifySnsSignatureDeps = {},
): Promise<boolean> {
  const algorithm =
    envelope.SignatureVersion === "1"
      ? "sha1"
      : envelope.SignatureVersion === "2"
        ? "sha256"
        : null;
  if (!algorithm) return false;
  if (!isAmazonHttpsUrl(envelope.SigningCertURL)) return false;

  try {
    const pem = await (deps.resolveCertificate ?? fetchCertificate)(
      envelope.SigningCertURL,
    );
    const key = createPublicKey(pem);
    return verifySignature(
      algorithm,
      Buffer.from(canonicalString(envelope), "utf8"),
      key,
      Buffer.from(envelope.Signature, "base64"),
    );
  } catch {
    return false;
  }
}

const CERTIFICATE_TTL_MS = 60 * 60 * 1000;
const certificates = new Map<string, { pem: string; expiresAt: number }>();

/**
 * Descarga el certificado de firma. Se cachea porque el certificado solo
 * rota cada cierto tiempo y el endpoint recibe un evento por cada envío.
 */
async function fetchCertificate(url: string): Promise<string> {
  const cached = certificates.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.pem;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`no se pudo descargar el certificado de firma: ${response.status}`);
  }
  const pem = await response.text();
  certificates.set(url, { pem, expiresAt: Date.now() + CERTIFICATE_TTL_MS });
  return pem;
}
