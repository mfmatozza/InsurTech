import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDatabase } from "../../db/client";
import { getCurrentUser } from "../auth";
import { Assistant } from "./assistant";
import type { TopicId } from "./replies";

export const metadata: Metadata = { title: "Assistente — InsurTech" };

export default async function AssistantPage() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) redirect("/accesso");

  // Reopen the latest conversation, so a reload or a return visit picks up where the user left off.
  const sql = getDatabase()!;
  const [conversation] = await sql<{ id: string; topic: TopicId }[]>`
    SELECT id, topic FROM conversations WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT 1
  `;
  const messages = conversation ? await sql<{ id: string; role: "user" | "assistant"; body: string }[]>`
    SELECT id::text, role, body FROM messages WHERE conversation_id = ${conversation.id} ORDER BY id
  ` : [];
  const documents = await sql<{ id: string; name: string; size: number }[]>`
    SELECT id, file_name AS name, size_bytes AS size FROM documents WHERE user_id = ${user.id} ORDER BY created_at
  `;

  return (
    <Assistant
      firstName={user.firstName}
      conversation={conversation ? { id: conversation.id, topic: conversation.topic, messages: [...messages] } : null}
      documents={[...documents]}
    />
  );
}
