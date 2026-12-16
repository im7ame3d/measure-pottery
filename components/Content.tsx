"use client";

import { setContent, type ContentMap } from "@/lib/content-store";

/** Makes the admin's text and image edits available to every component below (in the browser too). */
export function ContentProvider({ content, children }: { content: ContentMap; children: React.ReactNode }) {
  setContent(content);
  return <>{children}</>;
}
