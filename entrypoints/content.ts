import { gameKeyFromUrl } from "../src/shared/live-games";
import { whenSettled } from "../src/shared/settle";

const DEBUG = import.meta.env.MODE !== "prod";
const NAME_SELECTOR = ".font-bold.truncate.leading-snug.text-sm";
const COMMANDER_SELECTOR = ".text-xs.italic.text-gray-400.truncate.leading-snug.flex > div";

export default defineContentScript({
  // The whole site: SpellTable and Convoke open games from the lobby without a full page load,
  // and content scripts only load on a full page load (#35). Scrapes run only on game pages.
  matches: ["https://spelltable.wizards.com/*"],

  main() {
    // The popup injects this script when ↺ gets no answer; don't start a second copy.
    const flags = globalThis as { __edhScraperRunning?: boolean };
    if (flags.__edhScraperRunning) return;
    flags.__edhScraperRunning = true;

    let lastSerialized = "";
    let lastGameKey: string | null = null;

    /** The current game page, or null off a game. A new game always re-sends its players. */
    function currentGame(): string | null {
      const key = gameKeyFromUrl(location.href);
      if (key !== lastGameKey) {
        lastGameKey = key;
        lastSerialized = "";
      }
      return key;
    }

    function clockwisePos(el: Element, midX: number, midY: number): number {
      const rect = el.getBoundingClientRect();
      const isTop = rect.top + rect.height / 2 < midY;
      const isLeft = rect.left + rect.width / 2 < midX;
      if (isTop && isLeft) return 0; // top-left
      if (isTop && !isLeft) return 1; // top-right
      if (!isTop && !isLeft) return 2; // bottom-right
      return 3; // bottom-left
    }

    /** The seat around a name: the nearest ancestor (up to 6 levels) holding commanders. */
    function seatOf(nameEl: Element): Element {
      let container: Element = nameEl;
      for (let i = 0; i < 6; i++) {
        if (!container.parentElement) break;
        container = container.parentElement;
        if (container.querySelector(COMMANDER_SELECTOR)) return container;
      }
      return nameEl.parentElement?.parentElement?.parentElement ?? nameEl;
    }

    function scrape() {
      if (!currentGame()) return;

      const nameEls = Array.from(document.querySelectorAll(NAME_SELECTOR));
      if (nameEls.length === 0) return;

      const midX = window.innerWidth / 2;
      const midY = window.innerHeight / 2;

      const sorted = nameEls
        .map(seatOf)
        .sort((a, b) => clockwisePos(a, midX, midY) - clockwisePos(b, midX, midY));

      const playerData = sorted
        .map((seat) => {
          const name = seat.querySelector(NAME_SELECTOR)?.textContent?.trim().toLowerCase() ?? "";
          const commanders = Array.from(seat.querySelectorAll(COMMANDER_SELECTOR))
            .map((el) => el.textContent?.trim() ?? "")
            .filter(Boolean);
          return { name, commanders };
        })
        .filter((p) => p.name);

      const serialized = JSON.stringify(playerData);
      if (serialized === lastSerialized) return;
      lastSerialized = serialized;

      // Log only data, never DOM elements: the console keeps whatever it logs alive (#17).
      if (DEBUG) console.log("[SpellTable] Players changed:", serialized);
      chrome.runtime.sendMessage({
        action: "UPDATE_STORAGE",
        data: { playersOnPage: playerData, url: location.href },
      });
    }

    scrape();

    // The table changes many times a second; scrape once it settles, at most every 2 s (#17).
    const observer = new MutationObserver(whenSettled(scrape, { wait: 300, maxWait: 2000 }));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    // Manual refresh from the popup (↺): scrape now, without waiting.
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message.action === "SCRAPE_NOW") {
        lastSerialized = ""; // force re-send even if data matches last observed state
        scrape();
        sendResponse({ success: true });
      }
      return false;
    });
  },
});
