"use client";

import { createContext, useContext } from "react";
import { resolveAgentProfile, toolLabel, type AgentProfile } from "@/lib/agent-profile";

// The session's workspace agent profile, for components deep in the session view
// (tool labels in the transcript, replay, timeline and response-time panels).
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
