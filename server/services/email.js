// Strategies share send({to, subject, text}); switching provider does not change OTP logic.
export class DemoEmailProvider {
  async send() {
    /* Local preview: no email is sent and no secrets are logged. */
  }
}

export class BrevoEmailProvider {
  constructor({
    apiKey,
    senderEmail,
    senderName = "Riwayat",
    fetchImpl = fetch,
  }) {
    if (!apiKey || !senderEmail || !/^\S+@\S+\.\S+$/.test(senderEmail))
      throw Error("Configure BREVO_API_KEY and EMAIL_FROM for Brevo.");
    this.apiKey = apiKey;
    this.sender = { email: senderEmail, name: senderName };
    this.fetch = fetchImpl;
  }
  async send({ to, subject, text }) {
    const response = await this.fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": this.apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: this.sender,
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error("Email provider rejected the request.");
  }
}

export function createEmailProvider(env, { demo }) {
  const name = (env.EMAIL_PROVIDER || (demo ? "demo" : "brevo")).toLowerCase();
  if (name === "demo" && demo && env.NODE_ENV !== "production")
    return new DemoEmailProvider();
  if (name === "brevo")
    return new BrevoEmailProvider({
      apiKey: env.BREVO_API_KEY,
      senderEmail: env.EMAIL_FROM,
      senderName: env.EMAIL_FROM_NAME || "Riwayat",
    });
  throw Error(
    "Invalid EMAIL_PROVIDER. Demo is available only in local demo mode.",
  );
}
