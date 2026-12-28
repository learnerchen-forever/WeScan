import { addIcon } from "obsidian";

export const ICON_LIBRARY = "wescan-library";
export const ICON_LIVE = "wescan-live";

// 24 grid · 2px round-cap stroke · currentColor · no fill.

/** Stacked cards with lines: the data library / manager. */
const LIBRARY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M8 9h8"/><path d="M8 12.5h8"/><path d="M8 16h5"/></svg>`;

/** Pen nib touching a text line: live note inserted at the cursor. */
const LIVE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h9"/><path d="M4 11h7"/><path d="M4 15h5"/><path d="M4 19h12"/><path d="M20.5 6.5l-3 3-3-3 3-3z"/><path d="M17.5 6.5l-6.5 6.5-.5 2.5 2.5-.5 6.5-6.5"/></svg>`;

/** Register the plugin's custom icons. Call once in onload(). */
export function registerIcons(): void {
	addIcon(ICON_LIBRARY, LIBRARY_SVG);
	addIcon(ICON_LIVE, LIVE_SVG);
}
