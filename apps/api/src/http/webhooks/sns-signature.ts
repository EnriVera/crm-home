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
  if (
    envelope.Subject !== undefined &&
    envelope.Subject !== null &&
    typeof envelope.Subject !== "string"
  ) {
    return undefined;
  }
  return envelope as SnsEnvelope;
}

/**
 * Las URLs que SNS manda (el `SubscribeURL`) tienen que venir de
 * amazonaws.com por HTTPS: si no, cualquiera que controle la URL puede
 * confirmar una suscripción falsa.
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

/** El host donde SNS publica el certificado de firma. */
const SNS_SIGNING_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com$/;

/**
 * El certificado de firma tiene que venir del host de SNS y de ningún otro:
 * un certificado en un bucket de S3 lo controla quien lo subió, así que una
 * firma hecha con esa clave "verificaría" un sobre falso.
 */
export function isSnsSigningCertUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    return SNS_SIGNING_HOST.test(parsed.hostname);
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
    // Lo que cuenta es la PRESENCIA del Subject: un Subject vacío también
    // se firma.
    if (envelope.Subject !== undefined && envelope.Subject !== null) {
      lines.push("Subject", envelope.Subject);
    }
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

const CERTIFICATE_TTL_MS = 60 * 60 * 1000;
const CERTIFICATE_MAX_ENTRIES = 8;
const CERTIFICATE_MAX_BYTES = 64 * 1024;
const CERTIFICATE_TIMEOUT_MS = 5_000;

/** El `fetch` que descarga el certificado de firma. */
export type CertificateFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface CertificateResolverOptions {
  /** El `fetch` que descarga el certificado. */
  fetchImpl?: CertificateFetch;
  /** Cuánto espera la descarga antes de abortar. */
  timeoutMs?: number;
  /** El tamaño máximo del certificado. */
  maxBytes?: number;
  /** Cuántos certificados se guardan en la cache. */
  maxEntries?: number;
  /** Cuánto vive un certificado en la cache. */
  ttlMs?: number;
}

/**
 * Descarga el certificado de firma con límites: sin redirecciones, con
 * timeout, con tope de tamaño y con una cache acotada.
 */
export function createCertificateResolver(
  options: CertificateResolverOptions = {},
): (url: string) => Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CERTIFICATE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? CERTIFICATE_MAX_BYTES;
  const maxEntries = options.maxEntries ?? CERTIFICATE_MAX_ENTRIES;
  const ttlMs = options.ttlMs ?? CERTIFICATE_TTL_MS;
  const cache = new Map<string, { pem: string; expiresAt: number }>();

  return async (url: string): Promise<string> => {
    const cached = cache.get(url);
    if (cached && cached.expiresAt > Date.now()) return cached.pem;

    // Sin redirecciones: el certificado tiene que venir del host de SNS.
    const response = await fetchImpl(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(
        `no se pudo descargar el certificado de firma: ${response.status}`,
      );
    }
    const pem = await readLimitedBody(response, maxBytes);

    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(url, { pem, expiresAt: Date.now() + ttlMs });
    return pem;
  };
}

const defaultCertificateResolver = createCertificateResolver();

/**
 * Lee el cuerpo con un tope de tamaño: el certificado es un PEM chico y no
 * hace falta bajar lo que el servidor mande.
 */
async function readLimitedBody(
  response: Response,
  limit: number,
): Promise<string> {
  const body = response.body;
  if (!body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > limit) {
      throw new Error(`el certificado de firma excede los ${limit} bytes`);
    }
    return text;
  }

  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        throw new Error(`el certificado de firma excede los ${limit} bytes`);
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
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
  if (!isSnsSigningCertUrl(envelope.SigningCertURL)) return false;

  try {
    const pem = await (
      deps.resolveCertificate ?? defaultCertificateResolver
    )(envelope.SigningCertURL);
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
