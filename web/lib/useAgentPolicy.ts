"use client";

import { useCallback, useEffect, useState } from "react";

/// Local picks-agent policy controls (UI-only guardrails; the on-chain PolicyAdapter
/// enforces real limits once the account factory is deployed). Persisted in
/// localStorage so the agent rail, settings modal and header pill agree.
///
/// Money is integer kobo as a decimal string — never float.

export type AgentPolicy = {
  dailyLimitKobo: string;
  paused: boolean;
};

export const DEFAULT_POLICY: AgentPolicy = {
  dailyLimitKobo: "500000", // 5,000 NGN/day
  paused: false,
};

const KEY = "openshop.agent.policy";
const EVENT = "openshop:agent-policy";

function read(): AgentPolicy {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_POLICY;
    const parsed = JSON.parse(raw) as Partial<AgentPolicy>;
    const limit = typeof parsed.dailyLimitKobo === "string" && /^\d+$/.test(parsed.dailyLimitKobo)
      ? parsed.dailyLimitKobo
      : DEFAULT_POLICY.dailyLimitKobo;
    return { dailyLimitKobo: limit, paused: Boolean(parsed.paused) };
  } catch {
    return DEFAULT_POLICY;
  }
}

function write(policy: AgentPolicy) {
  try {
    localStorage.setItem(KEY, JSON.stringify(policy));
  } catch {
    /* storage disabled */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useAgentPolicy() {
  const [policy, setPolicy] = useState<AgentPolicy>(DEFAULT_POLICY);

  useEffect(() => {
    const sync = () => setPolicy(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const update = useCallback((next: Partial<AgentPolicy>) => {
    write({ ...read(), ...next });
  }, []);

  const reset = useCallback(() => write(DEFAULT_POLICY), []);

  return { policy, update, reset };
}
