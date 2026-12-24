export type MessageSender = "patient" | "bot" | "staff";
export type SendStatus =
  "queued" | "sending" | "sent" | "delivered" | "read" | "failed";
export type ConversationFilter = "all" | "unread" | "waiting";
export type ReplyLanguage = "en" | "ur" | "roman_ur";

export interface Conversation {
  id: string;
  number: string | null;
  profile_name: string;
  patient_name: string | null;
  last_message: { body: string; kind: string; sender: MessageSender | null };
  last_message_at: string | null;
  unread_count: number;
  awaiting_since: string | null;
  needs_staff: boolean;
  bot_paused: boolean;
  taken_over_by: string | null;
  window_open: boolean;
  window_expires_at: string | null;
}

export interface ChatMessage {
  id: string;
  direction: "in" | "out";
  sender: MessageSender;
  staff_name: string | null;
  kind: string;
  body: string;
  has_report_link: boolean;
  status: SendStatus | null;
  error_code: string | null;
  occurred_at: string;
}

export interface Page<T> {
  results: T[];
  has_more: boolean;
}

export interface QuickReply {
  id: string;
  title: string;
  body: string;
  language: ReplyLanguage;
}

export interface MessageTemplate {
  id: string;
  name: string;
  language: string;
  body: string;
  param_count: number;
}

export interface InboxSettings {
  is_connected: boolean;
  is_enabled: boolean;
  display_number: string;
  timings_en: string;
  timings_ur: string;
}

export interface PanelPatient {
  id: string;
  name: string;
  mrn: string;
  phone: string;
  whatsapp_numbers: string[];
  opted_in: boolean;
  reports: Array<{
    id: string;
    accession_id: string;
    status: string;
    created_at: string;
  }>;
  invoices: Array<{
    id: string;
    status: string;
    total: string;
    created_at: string;
  }>;
}

/** Unsent words and their send key; the key survives leaving the chat. */
export interface Draft {
  text: string;
  key: string;
}

export type OutgoingMessage =
  { body: string } | { template_id: string; params: string[] };
