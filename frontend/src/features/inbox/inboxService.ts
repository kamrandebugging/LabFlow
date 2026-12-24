import { apiRequest } from "../../lib/apiClient";
import type {
  ChatMessage,
  Conversation,
  ConversationFilter,
  InboxSettings,
  MessageTemplate,
  OutgoingMessage,
  Page,
  PanelPatient,
  QuickReply,
  ReplyLanguage,
} from "./types";

const conversation = (id: string): string => `/whatsapp/conversations/${id}`;

export type ConversationAction =
  "read" | "take-over" | "hand-back" | "mark-answered";

export const inboxService = {
  summary: (signal?: AbortSignal) =>
    apiRequest<{ unread: number; waiting: number }>("/whatsapp/summary", {
      signal,
    }),
  conversations: (
    query: { filter: ConversationFilter; q: string; limit: number },
    signal?: AbortSignal,
  ) =>
    apiRequest<Page<Conversation>>("/whatsapp/conversations", {
      query,
      signal,
    }),
  conversation: (id: string, signal?: AbortSignal) =>
    apiRequest<Conversation>(conversation(id), { signal }),
  messages: (id: string, limit: number, signal?: AbortSignal) =>
    apiRequest<Page<ChatMessage>>(`${conversation(id)}/messages`, {
      query: { limit },
      signal,
    }),
  /** `clientKey` makes a double click, or a retry after a lost reply, one send. */
  send: (id: string, clientKey: string, message: OutgoingMessage) =>
    apiRequest<ChatMessage>(`${conversation(id)}/messages`, {
      method: "POST",
      body: { client_key: clientKey, ...message },
    }),
  act: (id: string, action: ConversationAction) =>
    apiRequest<Conversation>(`${conversation(id)}/${action}`, {
      method: "POST",
    }),
  patients: (id: string, signal?: AbortSignal) =>
    apiRequest<{ results: PanelPatient[] }>(`${conversation(id)}/patient`, {
      signal,
    }),
  setOptIn: (id: string, patientId: string, optedIn: boolean) =>
    apiRequest<{ opted_in: boolean }>(`${conversation(id)}/opt-in`, {
      method: "POST",
      body: { patient_id: patientId, opted_in: optedIn },
    }),
  quickReplies: (signal?: AbortSignal) =>
    apiRequest<{ results: QuickReply[] }>("/whatsapp/quick-replies", {
      signal,
    }),
  addQuickReply: (body: {
    title: string;
    body: string;
    language: ReplyLanguage;
  }) =>
    apiRequest<QuickReply>("/whatsapp/quick-replies", { method: "POST", body }),
  deleteQuickReply: (id: string) =>
    apiRequest<void>(`/whatsapp/quick-replies/${id}`, { method: "DELETE" }),
  templates: (signal?: AbortSignal) =>
    apiRequest<{ results: MessageTemplate[] }>("/whatsapp/templates", {
      signal,
    }),
  settings: (signal?: AbortSignal) =>
    apiRequest<InboxSettings>("/whatsapp/settings", { signal }),
  saveSettings: (
    body: Partial<
      Pick<InboxSettings, "is_enabled" | "timings_en" | "timings_ur">
    >,
  ) =>
    apiRequest<InboxSettings>("/whatsapp/settings", { method: "PATCH", body }),
};
