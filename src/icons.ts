import { addIcon } from "obsidian";

export const ICON_WESCAN = "wescan-pen";
export const ICON_CARDS = "wescan-cards";
export const ICON_LIVE = "wescan-live";

// 24 grid · currentColor · matches the PenSync icon family.

/**
 * The new WeScan ribbon mark, derived from the PenSync app icon: a smart pen
 * tilted 45° with its clear tip pointing down-left, a display cutout and the
 * lens on the tip. Monochrome so Obsidian can tint it for either theme.
 */
const WESCAN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><g transform="translate(12 12) rotate(-135) translate(-12 -12)"><path fill-rule="evenodd" clip-rule="evenodd" d="M9.35 7.7h5.3c.86 0 1.55.7 1.55 1.55v9.1c0 .86-.7 1.55-1.55 1.55h-5.3c-.86 0-1.55-.7-1.55-1.55v-9.1c0-.86.7-1.55 1.55-1.55Zm1.15 2.5v6.7c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-6.7c0-.55-.45-1-1-1h-1c-.55 0-1 .45-1 1Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M10.2 6.5 10.95 3.3c.14-.66.73-1.13 1.4-1.13h.3c.68 0 1.26.47 1.4 1.13l.75 3.2h-4.6Zm2.87-1.6a.92.92 0 1 0-1.84 0 .92.92 0 0 0 1.84 0Z"/><rect x="7.55" y="10" width="1.15" height="2" rx=".55"/><rect x="7.55" y="13" width="1.15" height="3" rx=".55"/></g></svg>`;

/** Stacked word cards: the flashcards entry point. */
const CARDS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="6" width="14" height="14" rx="2"/><path d="M7 3.5h11A2.5 2.5 0 0 1 20.5 6v11"/><path d="M7 10.5h7"/><path d="M7 14h5"/></svg>`;

/** Scan frame around text: quick capture to the current note (PenSync ic_live). */
const LIVE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><rect x="3.2" y="4.4" width="5.4" height="2.2" rx="1.1"/><rect x="15.4" y="4.4" width="5.4" height="2.2" rx="1.1"/><rect x="3.2" y="17.4" width="5.4" height="2.2" rx="1.1"/><rect x="15.4" y="17.4" width="5.4" height="2.2" rx="1.1"/><rect x="3.2" y="4.4" width="2.2" height="5.4" rx="1.1"/><rect x="18.6" y="4.4" width="2.2" height="5.4" rx="1.1"/><rect x="3.2" y="14.2" width="2.2" height="5.4" rx="1.1"/><rect x="18.6" y="14.2" width="2.2" height="5.4" rx="1.1"/><rect x="9.2" y="7" width="5.6" height="1.8" rx=".9"/><rect x="11.1" y="7" width="1.8" height="10" rx=".9"/><rect x="9.2" y="15.2" width="5.6" height="1.8" rx=".9"/></svg>`;

/** Register the plugin's custom icons. Call once in onload(). */
export function registerIcons(): void {
	addIcon(ICON_WESCAN, WESCAN_SVG);
	addIcon(ICON_CARDS, CARDS_SVG);
	addIcon(ICON_LIVE, LIVE_SVG);
}
