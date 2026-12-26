import { Text } from "@octanejs/email";
import EmailLayout from "./layout.tsrx";

export interface OtpEmailProps {
  code?: string;
}

export default function OtpEmail({ code = "000000" }: OtpEmailProps) {
  return (
    <EmailLayout title="Tu código de acceso">
      <Text style={{ fontSize: "16px", marginBottom: "16px" }}>
        Ingresá el siguiente código para continuar:
      </Text>
      <Text
        style={{
          fontSize: "32px",
          fontWeight: "bold",
          letterSpacing: "6px",
          padding: "16px",
          backgroundColor: "#f0f0f0",
          textAlign: "center",
          borderRadius: "8px",
          marginBottom: "16px",
        }}
      >
        {code}
      </Text>
      <Text style={{ fontSize: "14px", color: "#666666", marginBottom: "8px" }}>
        Este código expira en 10 minutos.
      </Text>
      <Text style={{ fontSize: "14px", color: "#666666" }}>
        Si no lo solicitaste, ignorá este mensaje.
      </Text>
    </EmailLayout>
  );
}
