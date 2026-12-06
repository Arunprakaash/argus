"use client";

import { createContext, useContext } from "react";
import { cap, resolveAgentProfile, toolLabel, type AgentProfile } from "@/lib/agent-profile";

// The workspace's agent profile, provided once by the workspace layout: tool labels,
// and the words for the person on the call and the call itself.
const AgentProfileContext = createContext<AgentProfile>(resolveAgentProfile(null));

export function AgentProfileProvider({ profile, children }: { profile: AgentProfile; children: React.ReactNode }) {
  return <AgentProfileContext.Provider value={profile}>{children}</AgentProfileContext.Provider>;
}

export const useAgentProfile = () => useContext(AgentProfileContext);

/** Display name for a tool call under this workspace's profile. */
export function useToolLabel(): (name: string) => string {
  const profile = useAgentProfile();
  return (name) => toolLabel(profile, name);
}

/** This workspace's words, capitalised for labels: { Person: "Candidate", Conversation: "Interview" }. */
export function useTerms() {
  const { terms } = useAgentProfile();
  return { ...terms, Person: cap(terms.person), Conversation: cap(terms.conversation) };
}
