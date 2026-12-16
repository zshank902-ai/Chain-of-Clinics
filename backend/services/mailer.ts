import net from "node:net";
import tls from "node:tls";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSendResult {
  delivered: boolean;
  mode: "SMTP" | "SIMULATED";
  error?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim());
}

function readSmtpResponse(
  socket: net.Socket | tls.TLSSocket,
  timeoutMs = 8000
): Promise<{ code: number; lines: string[] }> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    const lines: string[] = [];

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("SMTP response timed out"));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
    }

    function onError(err: Error) {
      cleanup();
      reject(err);
    }

    function onClose() {
      cleanup();
      reject(new Error("SMTP connection closed unexpectedly"));
    }

    function onData(chunk: Buffer) {
      buffer += chunk.toString("utf8");
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? "";
      for (const line of parts) {
        if (!line) continue;
        lines.push(line);
        const match = /^(\d{3})([ -])(.*)$/.exec(line);
        if (match && match[2] === " ") {
          cleanup();
          resolve({ code: Number(match[1]), lines });
          return;
        }
      }
    }

    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);
  });
}

async function sendSmtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  expectedCodes: number[]
): Promise<string[]> {
  socket.write(`${command}\r\n`);
  const res = await readSmtpResponse(socket);
  if (!expectedCodes.includes(res.code)) {
    throw new Error(`SMTP error (${res.code}): ${res.lines.join(" | ")}`);
  }
  return res.lines;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function dotStuffBody(text: string): string {
  return text
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

/**
 * Sends a plain-text notification email via SMTP when `SMTP_HOST` is configured.
 * Falls back cleanly to local simulated logging when SMTP is not configured.
 */
export async function sendEmailNotification(
  msg: EmailMessage
): Promise<EmailSendResult> {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) {
    return { delivered: false, mode: "SIMULATED" };
  }

  const port = Number.parseInt(process.env.SMTP_PORT ?? "587", 10) || 587;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER?.trim() ?? "";
  const pass = process.env.SMTP_PASS ?? "";
  const fromRaw =
    process.env.SMTP_FROM?.trim() || "Meridian Clinics <noreply@clinicchain.local>";
  const envelopeFromMatch = /<([^>]+)>/.exec(fromRaw);
  const envelopeFrom = sanitizeHeaderValue(
    envelopeFromMatch ? envelopeFromMatch[1] : fromRaw
  );
  const toAddr = sanitizeHeaderValue(msg.to);

  let socket: net.Socket | tls.TLSSocket | null = null;
  try {
    socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("SMTP connect timed out")),
        8000
      );
      socket!.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });
      socket!.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const greeting = await readSmtpResponse(socket);
    if (greeting.code !== 220) {
      throw new Error(`SMTP greeting rejected (${greeting.code})`);
    }

    let ehloLines = await sendSmtpCommand(socket, "EHLO meridian.clinic", [250]);

    if (!secure && ehloLines.some((l) => l.toUpperCase().includes("STARTTLS"))) {
      await sendSmtpCommand(socket, "STARTTLS", [220]);
      socket = tls.connect({ socket, servername: host });
      await new Promise<void>((resolve, reject) => {
        (socket as tls.TLSSocket).once("secureConnect", resolve);
        socket!.once("error", reject);
      });
      ehloLines = await sendSmtpCommand(socket, "EHLO meridian.clinic", [250]);
    }

    if (user && pass) {
      const supportsPlain = ehloLines.some((l) =>
        l.toUpperCase().includes("PLAIN")
      );
      if (supportsPlain) {
        const token = Buffer.from(`\0${user}\0${pass}`, "utf8").toString("base64");
        await sendSmtpCommand(socket, `AUTH PLAIN ${token}`, [235]);
      } else {
        await sendSmtpCommand(socket, "AUTH LOGIN", [334]);
        await sendSmtpCommand(
          socket,
          Buffer.from(user, "utf8").toString("base64"),
          [334]
        );
        await sendSmtpCommand(
          socket,
          Buffer.from(pass, "utf8").toString("base64"),
          [235]
        );
      }
    }

    await sendSmtpCommand(socket, `MAIL FROM:<${envelopeFrom}>`, [250]);
    await sendSmtpCommand(socket, `RCPT TO:<${toAddr}>`, [250, 251]);
    await sendSmtpCommand(socket, "DATA", [354]);

    const payload = [
      `From: ${sanitizeHeaderValue(fromRaw)}`,
      `To: ${toAddr}`,
      `Subject: ${sanitizeHeaderValue(msg.subject)}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      dotStuffBody(msg.text),
      ".",
    ].join("\r\n");

    await sendSmtpCommand(socket, payload, [250]);
    try {
      await sendSmtpCommand(socket, "QUIT", [221]);
    } catch {
      // Ignore servers closing immediately after 250 OK
    }

    return { delivered: true, mode: "SMTP" };
  } catch (err) {
    return {
      delivered: false,
      mode: "SMTP",
      error: err instanceof Error ? err.message : "SMTP delivery failed",
    };
  } finally {
    socket?.destroy();
  }
}
