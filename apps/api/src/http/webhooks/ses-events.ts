import { defineEventHandler, type EventHandler } from "h3";
import type { EmailDeliveryOutcome } from "../../domain/ports/email-sending-repository";
import {
  isAmazonHttpsUrl,
  parseSnsEnvelope,
  verifySnsSignature,
  type SnsEnvelope,
} from "./sns-signature";

/**
 * El endpoint que recibe los eventos que SES publica (S4 de
 * `odd/tasks/email-queue-ses.md`).
 *
 * El endpoint SOLO registra lo que reportó el proveedor: no reenvía nada y
 * una demora del proveedor nunca devuelve una fila a la cola.
 */

/** El vocabulario canónico de lo que reportó el proveedor. */
export type DeliveryOutcome =
  | "delivered"
  | "delayed"
  | "undeliverable"
  | "complaint"
  | "failed";

/**
 * El `eventType` de SES y su traducción. Lo que no está en la tabla no se
 * registra: no es parte del vocabulario de la cola.
 */
const DELIVERY_BY_EVENT_TYPE: Readonly<Record<string, DeliveryOutcome>> = {
  Delivery: "delivered",
  DeliveryDelay: "delayed",
  Bounce: "undeliverable",
  Reject: "undeliverable",
  Complaint: "complaint",
  "Rendering Failure": "failed",
};

interface SesEventPayload {
  eventType?: string;
  mail?: { messageId?: string; timestamp?: string };
}

/** Lee el evento de SES que va dentro del mensaje del sobre. */
export function parseSesEvent(message: string): SesEventPayload | undefined {
  try {
    const parsed = JSON.parse(message) as SesEventPayload;
    if (typeof parsed !== "object" || parsed === null) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

/** La traducción del `eventType` de SES, si la hay. */
export function deliveryOf(eventType: string | undefined): DeliveryOutcome | undefined {
  if (!eventType) return undefined;
  return DELIVERY_BY_EVENT_TYPE[eventType];
}

/**
 * Los eventos repetidos no se registran dos veces. SNS reintenta la entrega
 * del mismo sobre, y sin esto la fila se anotaría varias veces.
 */
export interface DeliveryDedupe {
  has(key: string): boolean;
  mark(key: string): void;
}

export function createDeliveryDedupe(
  options: { ttlMs?: number; maxEntries?: number } = {},
): DeliveryDedupe {
  const ttlMs = options.ttlMs ?? 24 * 60 * 60 * 1000;
  const maxEntries = options.maxEntries ?? 10_000;
  const seen = new Map<string, number>();

  return {
    has(key) {
      const expiresAt = seen.get(key);
      if (expiresAt === undefined) return false;
      if (expiresAt <= Date.now()) {
        seen.delete(key);
        return false;
      }
      return true;
    },
    mark(key) {
      if (seen.size >= maxEntries) {
        const oldest = seen.keys().next();
        if (!oldest.done) seen.delete(oldest.value);
      }
      seen.set(key, Date.now() + ttlMs);
    },
  };
}

export interface SesEventsHandlerDeps {
  /**
   * Anota el resultado del proveedor en la fila. Devuelve si encontró la
   * fila: si no, el evento todavía no se puede anotar y hay que reintentarlo.
   */
  recorder: {
    recordDeliveryOutcome(outcome: EmailDeliveryOutcome): Promise<boolean>;
  };
  /** Solo recibe ids y clasificaciones: nunca `to`, `subject` ni `body`. */
  logger?: {
    warn: (message: string, context?: Record<string, unknown>) => void;
    error: (message: string, context?: Record<string, unknown>) => void;
  };
  /** Devuelve el PEM del certificado de firma. */
  resolveCertificate?: (url: string) => Promise<string>;
  /** Visita una URL (la confirmación de la suscripción). */
  fetchUrl?: (url: string) => Promise<{ ok: boolean; status: number }>;
  /** El único topic cuyos eventos se aceptan. */
  expectedTopicArn: string;
  /** La memoria de eventos repetidos. */
  dedupe?: DeliveryDedupe;
}

export function createSesEventsHandler(
  deps: SesEventsHandlerDeps,
): EventHandler {
  const logger = deps.logger ?? console;
  const dedupe = deps.dedupe ?? createDeliveryDedupe();

  return defineEventHandler(async (event) => {
    const raw = await event.req.text();
    const envelope = parseSnsEnvelope(raw);
    if (!envelope) return new Response("Bad Request", { status: 400 });

    if (envelope.TopicArn !== deps.expectedTopicArn) {
      logger.warn("[webhooks/ses] sobre de otro topic; se ignora");
      return new Response("Forbidden", { status: 403 });
    }

    const verified = await verifySnsSignature(envelope, {
      resolveCertificate: deps.resolveCertificate,
    });
    if (!verified) {
      logger.warn("[webhooks/ses] sobre sin firma válida; se ignora");
      return new Response("Forbidden", { status: 403 });
    }

    if (envelope.Type === "SubscriptionConfirmation") {
      await confirmSubscription(envelope, deps);
      return new Response("OK", { status: 200 });
    }
    // Una baja de suscripción (y cualquier otro tipo) no se registra.
    if (envelope.Type !== "Notification") return new Response("OK", { status: 200 });

    const payload = parseSesEvent(envelope.Message ?? "");
    if (!payload) return new Response("OK", { status: 200 });

    const delivery = deliveryOf(payload.eventType);
    const providerRef = payload.mail?.messageId;
    if (!delivery || !providerRef) return new Response("OK", { status: 200 });

    const key = [
      providerRef,
      payload.eventType,
      payload.mail?.timestamp ?? envelope.Timestamp,
    ].join("|");
    if (dedupe.has(key)) return new Response("OK", { status: 200 });

    const matched = await deps.recorder.recordDeliveryOutcome({
      providerRef,
      delivery,
    });
    if (!matched) {
      // La fila todavía no tiene la referencia del proveedor: el evento se
      // reintenta, no se pierde.
      logger.warn("[webhooks/ses] el evento no encontró su fila; se reintenta", {
        providerRef,
      });
      return new Response("Service Unavailable", { status: 503 });
    }
    dedupe.mark(key);
    return new Response("OK", { status: 200 });
  });
}

/**
 * Confirma la suscripción con el `SubscribeURL`. Solo se acepta una URL de
 * amazonaws.com: el endpoint no pide nada a un host ajeno.
 */
async function confirmSubscription(
  envelope: SnsEnvelope,
  deps: SesEventsHandlerDeps,
): Promise<void> {
  const logger = deps.logger ?? console;
  const url = envelope.SubscribeURL;
  if (!url || !isAmazonHttpsUrl(url)) {
    logger.warn("[webhooks/ses] confirmación sin SubscribeURL válido; se ignora");
    return;
  }
  try {
    await (deps.fetchUrl ?? ((target: string) => fetch(target)))(url);
  } catch {
    logger.warn("[webhooks/ses] no se pudo confirmar la suscripción");
  }
}
