/**
 * Lo que devuelve una plantilla: el asunto, el HTML y su alternativa en
 * texto plano.
 */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}
