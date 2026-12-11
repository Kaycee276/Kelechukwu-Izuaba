// Sends a Telegram message to the site owner when someone uses the contact form.
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in the environment. If either is
// missing, or Telegram is slow or down, this logs and returns without throwing,
// so the contact form keeps working for the visitor.

const MESSAGE_PREVIEW_LENGTH = 3000;
const REQUEST_TIMEOUT_MS = 5000;

type ContactNotification = {
  name: string;
  email: string;
  message: string;
  savedToDb: boolean;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Escape first, then cut, so an HTML entity like &amp; is never split in half
// (Telegram rejects the whole message if the HTML doesn't parse).
function escapeAndTruncate(value: string, max: number): string {
  const escaped = escapeHtml(value);
  if (escaped.length <= max) return escaped;
  return `${escaped.slice(0, max).replace(/&[a-z]*$/, "")}…`;
}

function buildText({ name, email, message, savedToDb }: ContactNotification): string {
  const lines = [
    "<b>New message from your portfolio</b>",
    "",
    `<b>Name:</b> ${escapeAndTruncate(name, 200)}`,
    `<b>Email:</b> ${escapeAndTruncate(email, 200)}`,
    "",
    escapeAndTruncate(message, MESSAGE_PREVIEW_LENGTH),
  ];

  if (!savedToDb) {
    lines.push("", "<i>Heads up: this one did not save to the database.</i>");
  }

  // Longest case is about 200 + 200 + 3000 characters plus labels, well under Telegram's limit.
  return lines.join("\n");
}

export async function notifyTelegram(notification: ContactNotification): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.warn("[Telegram] TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set, skipping alert");
    return false;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: buildText(notification),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      // Telegram's error body never contains the token, so it is safe to log.
      const body = await res.text().catch(() => "");
      console.error(`[Telegram] sendMessage failed with ${res.status}: ${body}`);
      return false;
    }

    return true;
  } catch (err) {
    // Log only the error name and message, never the request URL (it holds the token).
    const reason = err instanceof Error ? `${err.name}: ${err.message}` : "unknown error";
    console.error(`[Telegram] sendMessage error: ${reason}`);
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
