/**
 * Pide el drenaje sin devolver una promise: si devolviera una, el llamador
 * podría esperarla y el envío volvería a bloquear la respuesta (S1).
 */
export interface EmailDispatchTrigger {
  /** Pide un drenaje inmediato. No bloquea al llamador. */
  request(): void;
}
