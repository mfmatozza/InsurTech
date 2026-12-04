import { getDatabase } from "../../../db/client";
import { getCurrentUser, isSameOrigin, isUuid, readJson, reply } from "../../auth";
import { isTopic, replyTo, topics, type TopicId } from "../../assistente/replies";

type Message = { id: string; role: "user" | "assistant"; body: string };

// POST { topic } starts a conversation from an option tile.
// POST { conversationId, text } adds a typed message to it.
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply({ error: "forbidden" }, 403);
  const input = await readJson(request);
  if (!input) return reply({ error: "invalid" }, 400);
  const sql = getDatabase();
  if (!sql) return reply({ error: "unavailable" }, 503);

  try {
    const user = await getCurrentUser();
    if (!user) return reply({ error: "signed_out" }, 401);

    if (isTopic(input.topic)) {
      const topic = input.topic;
      const [conversation] = await sql<{ id: string }[]>`
        INSERT INTO conversations (user_id, topic) VALUES (${user.id}, ${topic}) RETURNING id
      `;
      const messages = await sql<Message[]>`
        INSERT INTO messages (conversation_id, role, body)
        VALUES (${conversation.id}, 'user', ${topics.find((t) => t.id === topic)!.title}),
               (${conversation.id}, 'assistant', ${replyTo(topic)})
        RETURNING id::text, role, body
      `;
      return reply({ conversationId: conversation.id, messages }, 201);
    }

    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!isUuid(input.conversationId) || !text || text.length > 2000 || text.includes("\0")) {
      return reply({ error: "invalid" }, 400);
    }
    const [conversation] = await sql<{ topic: TopicId }[]>`
      SELECT topic FROM conversations WHERE id = ${input.conversationId} AND user_id = ${user.id}
    `;
    if (!conversation) return reply({ error: "not_found" }, 404);
    const messages = await sql<Message[]>`
      INSERT INTO messages (conversation_id, role, body)
      VALUES (${input.conversationId}, 'user', ${text}),
             (${input.conversationId}, 'assistant', ${replyTo(conversation.topic, text)})
      RETURNING id::text, role, body
    `;
    return reply({ messages }, 201);
  } catch {
    console.warn("Assistant storage unavailable.");
    return reply({ error: "unavailable" }, 503);
  }
}
