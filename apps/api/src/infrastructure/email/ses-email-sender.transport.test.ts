import { afterAll, beforeAll, expect, test } from "bun:test";
import https from "node:https";
import {
  createSesClient,
  createSesEmailSender,
} from "./ses-email-sender";

/**
 * El transporte real de SES (S4 de `odd/tasks/email-queue-ses.md`).
 *
 * Los tests del adapter inyectan un cliente doble: pasan aunque el cliente
 * real no pueda ni hacer una request. Acá el cliente lo arma la fábrica del
 * adapter —con su handler, sus agentes y sus timeouts— y lo apunta a un
 * servidor TLS local, así que la request sale por el socket y el `MessageId`
 * vuelve del servidor.
 */

/**
 * Certificado y clave del servidor TLS local. Valen solo para `localhost`:
 * son material de test, no credenciales de nadie.
 */
const SERVER_CERT = `-----BEGIN CERTIFICATE-----
MIIDBjCCAe6gAwIBAgIUXaVjDW+IDvQ/+zKQNxFSVcwjUWAwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIwOTIwNTIyOFoYDzIxMjYx
MTE1MjA1MjI4WjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQCokkbF4QiZx9vSx2Sak+TV4bfzxOtSRSjGSjxwSX8R
xjAooPGMmmazQvtpIjoCM3Jg0kvEm50ERromTKPFFFCleilORNnTUwE5WZ2zKbdT
z3NVIE02W5KqAtra97k8MrtwuOzdUEDuyKBHuGcpQDCK+g4LtqHBdnSpLVZSEfDX
MIBw5N9yhBd99CSIOP//fFMMeHVnkKl4+tGAiFhLJHHNOjmwkxbJJC7/gqrKgXbk
jz74MGoegsNIjIC6eQiBz536NH6WEpF6FHW0y2IQX5E1tupwOrIQPwH72W4eCWWf
+UXsUxa7lWOt0ojJPsUOyrxNmZFebtptrD+FNkiiptQ/AgMBAAGjTjBMMB0GA1Ud
DgQWBBT1dScCPpBYv2owNkI9tFDMBtFKPDAPBgNVHRMBAf8EBTADAQH/MBoGA1Ud
EQQTMBGCCWxvY2FsaG9zdIcEfwAAATANBgkqhkiG9w0BAQsFAAOCAQEAaoCKwKAi
CFNzO42E+2f2xIH21b4/Ffn1gd82G24BLPbc5DOlVkRdTULDOXJVat8TTcPS4BEX
vRUAdls0fXauHLaOBDz8Wb/254wNNCpijUmQQSeP+mk+H7+rMf9GRFDoD1YUTwf7
1dhxcAJYcwbgZRi0/10x8ZkgCglyZuww4/i9S8dRPLzC5K3NXjHI/TW8I0W+Ha/k
uDBk3o7STgad0mbtuB0CwIxjajQNhEoSNNJy0HsI154XK+YTbu20StyQ+/pEiI3l
TjfOJpH7D0GIA9/wFht9db9MYsWa0o5WxUS7EjWkWVxylBzP3xTPfgvflCEBUlqd
PRWNqg7UgDV6Xg==
-----END CERTIFICATE-----`;

const SERVER_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQCokkbF4QiZx9vS
x2Sak+TV4bfzxOtSRSjGSjxwSX8RxjAooPGMmmazQvtpIjoCM3Jg0kvEm50ERrom
TKPFFFCleilORNnTUwE5WZ2zKbdTz3NVIE02W5KqAtra97k8MrtwuOzdUEDuyKBH
uGcpQDCK+g4LtqHBdnSpLVZSEfDXMIBw5N9yhBd99CSIOP//fFMMeHVnkKl4+tGA
iFhLJHHNOjmwkxbJJC7/gqrKgXbkjz74MGoegsNIjIC6eQiBz536NH6WEpF6FHW0
y2IQX5E1tupwOrIQPwH72W4eCWWf+UXsUxa7lWOt0ojJPsUOyrxNmZFebtptrD+F
NkiiptQ/AgMBAAECggEACpXk8GptxYytElLQz5+Xnf/dfDAuCRtjQvT/mORgDmEb
q/F4gsqqxguWwFkUu3WB4Tl4Ctrj6UsekNSPOMIl0uLw9179wQidV6JTTyBS7Rz4
sj6j48KHyPC5hraTF9E3v3s4ySh0a2Wrj4xDwG2tMPqy4D3/ul5boH95exAnowAx
/dKGFXa4K9fiDca0ScxYhzcMX4ojCtxaEdVZa5HVs2iNaqZqbTjEbaA/IRrlrE5x
k9rTxb1CMm4Wr8z0fzLQcGYplrIj3t0TYf8Dc25KG7/zq5ACY/KpaL+MSp+sPUWK
X8aQEu6J6Dbio0oyP6xpTl7TMVJ5h5rAKQudCJA7wQKBgQDdnyZ7o/IL1rvr0xwu
7fyvOUpJRKZiKQECNJQgl68zVxmJ3Jk2DEgY6rGwmbyhCSiyGMxi6qtGxYBaybGe
fpujWyikfAPTBqGOMOINpms4Kg21R/J+yoZr+0XnMe/W5DJaprYYBDemahs9zs8Q
GAShHXP5BvfGY9fduPBe4/rPcwKBgQDCuHBNRZAhiDhsZPIIjzhC/YGNeip0pGYh
cvK8TOJKSrp6KwmzJ7mBGkivCLCCFwDhC0O0arsyK3Hz4Z+MhI+jZ9L/VfgMYDIA
GXsVasU5o3R+cnxd0ryEqDikpUJvSbT0d6yk+iLb6U9AQBbsubf4G/LhfEsbzNnx
GGP2SAxdBQKBgQDFYrQhttkjljN1TGdznN9LKRlyvEP8dUzCrBWqGa8faNoEIYgL
zVCBcLal9ac9Pi0Swmd3Sk8WD13MfotGALmZ+tzt8s5tKyDExeDwC2K/eSUQam4e
Yz7p+bg+vAlDOadnecgBB/CQtTxiBkoBqYKmBNd/2qbf+ZkPj2H3AdIm5QKBgH5/
MT2RtluCUh1gyrdyyzsB0zrkpVYXQt3x/e0ECXH38ALTmL6RTPqo55UGERzB8uk/
1yEKwUeLX8DuzyaLK4EdPr5vy+/GQlU8OHCmZy/VlyVaHJ8a+ys22W1kiq8fc/Xp
FPgsI583hyuXNw1cbT46ceO4SlbqEp+El9Pz5Ew9AoGBAMw0YWwKd2GNEu/mYMaF
7QLRZw+bdYIcVzxj9/bJ6zv4y0KI8GAxnmTcxTbdmLfYx2wSS4WxhrREwYL+86gi
CrWpitb9NvfEM33Sujf19QREdvEKxceoLPwlzA6syPanFf/hKDOcz0TjTieITpBU
I+9x41Nv2mwN7GnNC+K/fu/A
-----END PRIVATE KEY-----`;

interface ReceivedRequest {
  method: string;
  url: string;
  authorization: string | undefined;
}

const MESSAGE_ID = "0100018-local-message";

/**
 * Credenciales falsas: el cliente de SES firma la request y sin credenciales
 * el error seria de credenciales, no de transporte.
 */
const ORIGINAL_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const ORIGINAL_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;

beforeAll(() => {
  process.env.AWS_ACCESS_KEY_ID = "test-access-key";
  process.env.AWS_SECRET_ACCESS_KEY = "test-secret-key";
});

afterAll(() => {
  restoreEnv("AWS_ACCESS_KEY_ID", ORIGINAL_ACCESS_KEY_ID);
  restoreEnv("AWS_SECRET_ACCESS_KEY", ORIGINAL_SECRET_ACCESS_KEY);
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** Un servidor TLS local que responde como lo haría la API de SES v2. */
async function startTlsServer(): Promise<{
  port: number;
  requests: ReceivedRequest[];
  close: () => Promise<void>;
}> {
  const requests: ReceivedRequest[] = [];
  const server = https.createServer(
    { key: SERVER_KEY, cert: SERVER_CERT },
    (req, res) => {
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        authorization: req.headers.authorization,
      });
      req.resume();
      res.writeHead(200, { "content-type": "application/x-amz-json-1.1" });
      res.end(JSON.stringify({ MessageId: MESSAGE_ID }));
    },
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return {
    port,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

test("el sender habla TLS de verdad y vuelve el MessageId del servidor", async () => {
  const server = await startTlsServer();
  const sender = createSesEmailSender({
    config: { region: "us-east-1", from: "no-reply@crmhome.app" },
    clientFactory: (config) =>
      createSesClient(
        config,
        { connectionTimeoutMs: 5_000, requestTimeoutMs: 10_000 },
        { endpoint: `https://127.0.0.1:${server.port}`, ca: SERVER_CERT },
      ),
  });

  try {
    const result = await sender.send({
      from: "no-reply@crmhome.app",
      to: "user@example.com",
      subject: "Tu código de acceso",
      body: "041283",
      text: "041283",
    });

    expect(result).toEqual({ providerRef: MESSAGE_ID });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]!.method).toBe("POST");
    expect(server.requests[0]!.url).toBe("/v2/email/outbound-emails");
    expect(server.requests[0]!.authorization).toContain("AWS4-HMAC-SHA256");
  } finally {
    await sender.close();
    await server.close();
  }
});

test("el mismo cliente sirve varias requests seguidas", async () => {
  const server = await startTlsServer();
  const sender = createSesEmailSender({
    config: { region: "us-east-1", from: "no-reply@crmhome.app" },
    clientFactory: (config) =>
      createSesClient(
        config,
        { connectionTimeoutMs: 5_000, requestTimeoutMs: 10_000 },
        { endpoint: `https://127.0.0.1:${server.port}`, ca: SERVER_CERT },
      ),
  });

  try {
    const first = await sender.send({
      from: "no-reply@crmhome.app",
      to: "user@example.com",
      subject: "Tu código de acceso",
      body: "041283",
      text: "041283",
    });
    const second = await sender.send({
      from: "no-reply@crmhome.app",
      to: "user@example.com",
      subject: "Tu código de acceso",
      body: "041283",
      text: "041283",
    });

    expect(first).toEqual({ providerRef: MESSAGE_ID });
    expect(second).toEqual({ providerRef: MESSAGE_ID });
    expect(server.requests).toHaveLength(2);
  } finally {
    await sender.close();
    await server.close();
  }
});
