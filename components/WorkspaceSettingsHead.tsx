"use client";

import { useRouter } from "next/navigation";
import Select from "./Select";
import { workspaceSettingsPath, type WorkspaceSettingsSection } from "@/lib/slug";

export type WorkspaceOption = { slug: string; name: string };

/** Title of an org settings page that belongs to one workspace, with a picker when you're in more than one. */
export default function WorkspaceSettingsHead({ title, sub, section, orgSlug, current, workspaces }: {
  title: string;
  sub: string;
  section: WorkspaceSettingsSection;
  orgSlug: string;
  current: string;
  workspaces: WorkspaceOption[];
}) {
  const router = useRouter();
  return (
    <div className="set-head int-head">
      <div>
        <h1 className="page">{title}</h1>
        <p className="sub">{sub}</p>
      </div>
      {workspaces.length > 1 && (
        <Select
          label="Workspace"
          value={current}
          options={workspaces.map((w) => ({ value: w.slug, label: w.name }))}
          onChange={(slug) => router.push(workspaceSettingsPath(orgSlug, section, slug))}
        />
      )}
    </div>
  );
}
