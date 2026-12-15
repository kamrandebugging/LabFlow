import { afterEach, describe, expect, it } from "vitest";

import {
  answerTabPings,
  followSession,
  markTabSession,
  tabMayResume,
} from "@/features/auth/tabSession";

describe("tab session guard", () => {
  const originalChannel = globalThis.BroadcastChannel;
  let channels: FakeChannel[] = [];

  /** Delivers to every other open channel, like the browser's. */
  class FakeChannel {
    onmessage: ((event: MessageEvent) => void) | null = null;
    constructor() {
      channels.push(this);
    }
    postMessage(data: unknown): void {
      for (const other of channels) {
        if (other !== this) {
          queueMicrotask(() => other.onmessage?.({ data } as MessageEvent));
        }
      }
    }
    close(): void {
      channels = channels.filter((channel) => channel !== this);
    }
  }

  const install = (): void => {
    globalThis.BroadcastChannel =
      FakeChannel as unknown as typeof BroadcastChannel;
  };

  afterEach(() => {
    window.sessionStorage.clear();
    globalThis.BroadcastChannel = originalChannel;
    channels = [];
  });

  it("lets a signed-in tab restore after a reload", async () => {
    install();
    markTabSession();
    await expect(tabMayResume(10)).resolves.toBe(true);
  });

  it("refuses a new tab when no signed-in tab is open", async () => {
    install();
    await expect(tabMayResume(10)).resolves.toBe(false);
  });

  it("lets a new tab in while a signed-in tab answers", async () => {
    install();
    // The other tab has its own storage; only the flag it answers with is read.
    const peer = new FakeChannel();
    peer.onmessage = (event) => {
      if (event.data === "ping") peer.postMessage("pong");
    };
    await expect(tabMayResume(50)).resolves.toBe(true);
  });

  it("a tab without a session does not vouch for others", async () => {
    install();
    const stop = answerTabPings();
    await expect(tabMayResume(20)).resolves.toBe(false);
    stop();
  });

  it("clears the flag on sign-out, but not before any sign-in", () => {
    followSession(true, false);
    expect(window.sessionStorage.getItem("labflow.tab")).toBe("1");
    followSession(false, false);
    expect(window.sessionStorage.getItem("labflow.tab")).toBe("1");
    followSession(false, true);
    expect(window.sessionStorage.getItem("labflow.tab")).toBeNull();
  });
});
