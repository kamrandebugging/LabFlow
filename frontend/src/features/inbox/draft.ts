import type { Draft } from "./types";

/**
 * Different words are a different message, so they get a new key. The same
 * words keep theirs: if the reply to a send was lost and staff press Send
 * again, even after visiting another chat, the server sends it once.
 */
export function newDraft(text: string): Draft {
  return { text, key: crypto.randomUUID() };
}
