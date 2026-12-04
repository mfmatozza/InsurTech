import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDatabase } from "../../db/client";
import { getCurrentUser, isUuid } from "../auth";
import { Assistant } from "./assistant";
import type { TopicId } from "./replies";

export const metadata: Metadata = { title: "Assistente — InsurTech" };

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ c?: string; nuova?: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) redirect("/accesso");
  const { c, nuova } = await searchParams;

  const sql = getDatabase()!;
  const conversations = await sql<{ id: string; topic: TopicId; createdAt: Date }[]>`
    SELECT id, topic, created_at AS "createdAt" FROM conversations
    WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT 100
  `;
  // ?c= opens a past conversation, ?nuova starts a new one; otherwise reopen the latest.
  const conversation = nuova !== undefined ? undefined
    : isUuid(c) ? conversations.find((entry) => entry.id === c) : conversations[0];
  const messages = conversation ? await sql<{ id: string; role: "user" | "assistant"; body: string }[]>`
    SELECT id::text, role, body FROM messages WHERE conversation_id = ${conversation.id} ORDER BY id
  ` : [];
  const documents = await sql<{ id: string; name: string; size: number }[]>`
    SELECT id, file_name AS name, size_bytes AS size FROM documents WHERE user_id = ${user.id} ORDER BY created_at
  `;

  return (
    <Assistant
      key={conversation?.id ?? "nuova"}
      firstName={user.firstName}
      conversations={conversations.map((entry) => ({ id: entry.id, topic: entry.topic, createdAt: entry.createdAt.toISOString() }))}
      conversation={conversation ? { id: conversation.id, topic: conversation.topic, messages: [...messages] } : null}
      documents={[...documents]}
    />
  );
}
