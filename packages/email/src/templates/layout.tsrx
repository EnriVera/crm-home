import { Body, Container, Head, Html, Section, Text } from "@octanejs/email";

export interface EmailLayoutProps {
  /** El encabezado del email: es la marca, no el contenido. */
  title: string;
  children?: unknown;
}

/**
 * La envoltura compartida de todos los emails: el shell, los estilos y la
 * marca. Una plantilla nueva es solo su contenido.
 */
export default function EmailLayout({ title, children }: EmailLayoutProps) {
  return (
    <Html lang="es">
      <Head />
      <Body style={{ backgroundColor: "#f6f6f6", fontFamily: "sans-serif", padding: "20px" }}>
        <Container
          style={{
            margin: "0 auto",
            padding: "24px",
            maxWidth: "480px",
            backgroundColor: "#ffffff",
            borderRadius: "8px",
          }}
        >
          <Section>
            <Text style={{ fontSize: "20px", fontWeight: "bold", marginBottom: "16px" }}>
              {title}
            </Text>
            {children}
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
