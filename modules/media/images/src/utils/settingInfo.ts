import { Setting } from "obsidian";

/** Use the suite's visible description row rather than hover-only explanations. */
export function addInfoIcon(setting: Setting, description?: string): void {
    if (description) setting.setDesc(description);
}
