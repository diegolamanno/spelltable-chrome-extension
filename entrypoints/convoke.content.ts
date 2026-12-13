import { gameKeyFromUrl } from "../src/shared/live-games";
import { whenSettled } from "../src/shared/settle";

const DEBUG = import.meta.env.MODE !== "prod";

export default defineContentScript({
  // The whole site: SpellTable and Convoke open games from the lobby without a full page load,
  // and content scripts only load on a full page load (#35). Scrapes run only on game pages.
  matches: ["https://convoke.games/*"],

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

    function scrape() {
      if (!currentGame()) return;

      const slots = Array.from(document.querySelectorAll<HTMLElement>(".slot[data-player-name]"));
      if (slots.length === 0) return;

      const midX = window.innerWidth / 2;
      const midY = window.innerHeight / 2;

      const sorted = [...slots].sort(
        (a, b) => clockwisePos(a, midX, midY) - clockwisePos(b, midX, midY)
      );

      const playerData = sorted
        .map((slot) => {
          const name = (slot.dataset.playerName ?? "").trim().toLowerCase();
          const commanders = Array.from(slot.querySelectorAll(".commander-name-part"))
            .map((el) => el.textContent?.trim() ?? "")
            .filter(Boolean);
          return { name, commanders };
        })
        .filter((p) => p.name);

      const serialized = JSON.stringify(playerData);
      if (serialized === lastSerialized) return;
      lastSerialized = serialized;

      // Log only data, never DOM elements: the console keeps whatever it logs alive (#17).
      if (DEBUG) console.log("[Convoke] Players changed:", serialized);
      chrome.runtime.sendMessage({
        action: "UPDATE_STORAGE",
        data: { playersOnPage: playerData, url: location.href },
      });
    }

    scrape();

    // The table changes many times a second; scrape once it settles, at most every 2 s (#17).
    const observer = new MutationObserver(whenSettled(scrape, { wait: 300, maxWait: 2000 }));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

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
