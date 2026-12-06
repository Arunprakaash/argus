"use client";

import { createContext, useContext } from "react";
import type { OrgPermission, Permission } from "@/lib/permissions";
import type { WorkspaceAccess } from "@/lib/tenancy";

// The workspace a dashboard page is rendering, for client components: its id
// (for API calls), URL prefix (for links) and the viewer's permissions in it.

const Ctx = createContext<WorkspaceAccess | null>(null);

export function WorkspaceProvider({ value, children }: { value: WorkspaceAccess; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceAccess {
  const ws = useContext(Ctx);
  if (!ws) throw new Error("useWorkspace outside a workspace page");
  return ws;
}

export const useCan = (p: Permission) => useWorkspace().permissions.includes(p);
export const useCanOrg = (p: OrgPermission) => useWorkspace().org.permissions.includes(p);
