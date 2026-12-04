import { getDatabase } from "../../../db/client";
import {
  clearAttempts, clientAddress, decoyPasswordCheck, endSession, getCurrentUser, hashPassword, hashToken, isSameOrigin, isUuid,
  newToken, overAttemptLimit, passwordMax, passwordMin, readJson, reply, startSession, verifyPassword,
} from "../../auth";
import { normalizeEmail } from "../../quote-company";

const text = (value: unknown, limit: number) =>
  typeof value === "string" && value.length <= limit && !value.includes("\0") ? value : null;

function readPassword(value: unknown) {
  const password = text(value, passwordMax);
  return password && password.length >= passwordMin ? password : null;
}

// The quote request saved in the wizard becomes the account's, unless it already belongs to someone.
async function claimRequest(userId: string, requestId: unknown) {
  const sql = getDatabase();
  if (!sql || !isUuid(requestId)) return;
  await sql`UPDATE quote_requests SET user_id = ${userId} WHERE id = ${requestId} AND user_id IS NULL`;
}

async function sendResetEmail(to: string, link: string) {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!key || !from) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to,
      subject: "Reimposta la password",
      text: `Per scegliere una nuova password apri questo link entro un'ora:\n\n${link}\n\nSe non hai chiesto tu il cambio, ignora questa email.`,
    }),
  });
  return response.ok;
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    return reply({ user: user && { email: user.email, firstName: user.firstName } });
  } catch {
    return reply({ user: null });
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply({ error: "forbidden" }, 403);
  const input = await readJson(request);
  if (!input) return reply({ error: "invalid" }, 400);
  const sql = getDatabase();
  if (!sql) return reply({ error: "unavailable" }, 503);
  const address = clientAddress(request);

  try {
    switch (input.action) {
      case "signup": {
        const email = normalizeEmail(text(input.email, 254) ?? "");
        const password = readPassword(input.password);
        if (!email || !password) return reply({ error: "invalid" }, 400);
        if (await overAttemptLimit({ [`signup:${address}`]: 20 }, 60)) return reply({ error: "too_many" }, 429);
        const [user] = await sql<{ id: string }[]>`
          INSERT INTO users (email, password_hash, first_name, last_name)
          VALUES (${email}, ${await hashPassword(password)},
            ${text(input.firstName, 100)?.trim() || null}, ${text(input.lastName, 100)?.trim() || null})
          ON CONFLICT (email) DO NOTHING
          RETURNING id
        `;
        if (!user) return reply({ error: "exists" }, 409);
        await claimRequest(user.id, input.requestId);
        await startSession(user.id);
        return reply({ ok: true }, 201);
      }

      case "login": {
        const email = normalizeEmail(text(input.email, 254) ?? "");
        const password = text(input.password, passwordMax);
        if (!email || !password) return reply({ error: "invalid" }, 400);
        // Only failures count: a right password clears this email's counter. The address limit is
        // higher because a whole office can share one connection.
        if (await overAttemptLimit({ [`login:${email}`]: 8, [`login-ip:${address}`]: 40 })) {
          return reply({ error: "too_many" }, 429);
        }
        const [user] = await sql<{ id: string; passwordHash: string }[]>`
          SELECT id, password_hash AS "passwordHash" FROM users WHERE email = ${email}
        `;
        const valid = user ? await verifyPassword(password, user.passwordHash) : await decoyPasswordCheck(password);
        if (!user || !valid) return reply({ error: "wrong_credentials" }, 401);
        await clearAttempts([`login:${email}`]);
        await claimRequest(user.id, input.requestId);
        await startSession(user.id);
        return reply({ ok: true });
      }

      case "claim": {
        const user = await getCurrentUser();
        if (!user) return reply({ error: "signed_out" }, 401);
        await claimRequest(user.id, input.requestId);
        return reply({ ok: true });
      }

      case "logout": {
        await endSession();
        return reply({ ok: true });
      }

      case "forgot": {
        const email = normalizeEmail(text(input.email, 254) ?? "");
        if (!email) return reply({ error: "invalid" }, 400);
        if (!process.env.RESEND_API_KEY?.trim() || !process.env.EMAIL_FROM?.trim()) {
          return reply({ error: "email_unavailable" }, 503);
        }
        if (await overAttemptLimit({ [`forgot:${email}`]: 3, [`forgot-ip:${address}`]: 20 }, 60)) {
          return reply({ error: "too_many" }, 429);
        }
        const [user] = await sql<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
        if (user) {
          const token = newToken();
          await sql`
            INSERT INTO password_resets (token_hash, user_id, expires_at)
            VALUES (${hashToken(token)}, ${user.id}, now() + interval '1 hour')
          `;
          const link = `${new URL(request.url).origin}/accesso?reimposta=${token}`;
          if (!await sendResetEmail(email, link)) return reply({ error: "unavailable" }, 503);
        }
        // Same answer whether or not the account exists.
        return reply({ ok: true });
      }

      case "reset": {
        const token = text(input.token, 100);
        const password = readPassword(input.password);
        if (!token || !password) return reply({ error: "invalid" }, 400);
        if (await overAttemptLimit({ [`reset-ip:${address}`]: 10 })) return reply({ error: "too_many" }, 429);
        const passwordHash = await hashPassword(password);
        const userId = await sql.begin(async (transaction) => {
          const [reset] = await transaction<{ userId: string }[]>`
            UPDATE password_resets SET used_at = now()
            WHERE token_hash = ${hashToken(token)} AND used_at IS NULL AND expires_at > now()
            RETURNING user_id AS "userId"
          `;
          if (!reset) return null;
          await transaction`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${reset.userId}`;
          // A new password signs out every other device.
          await transaction`DELETE FROM sessions WHERE user_id = ${reset.userId}`;
          return reset.userId;
        });
        if (!userId) return reply({ error: "expired" }, 410);
        await startSession(userId);
        return reply({ ok: true });
      }

      default:
        return reply({ error: "invalid" }, 400);
    }
  } catch {
    console.warn("Account service unavailable.");
    return reply({ error: "unavailable" }, 503);
  }
}
