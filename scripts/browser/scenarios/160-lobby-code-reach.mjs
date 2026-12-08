// The Microsoft Store's reviewers made a campaign in the app, read the room
// code off its lobby to a second player, and that player was told no table
// answers to it: the Room code card showed a code, a QR and a 127.0.0.1 link
// while the app's world was on that device alone, and sharing it online was
// a dialog away. The app was sent back for it. On a world one of the apps
// hosts, the card now leads with the Share online switch and holds out only
// what leads here: nothing but the switch while the world is offline, the QR
// and the link on its Wi-Fi, and the code once it is online. The invite
// dialog keeps the same rule. A server someone runs shows its code as ever.
import { check, eventually, untilStill } from "../lib.mjs";

const PUBLIC = "https://play-standin.example";
const WIFI = "http://192.168.1.20:3210";

export default {
  name: "lobby-code-reach",
  viewports: ["desktop", "phone"],
  // The app's tunnel is stood in for on window.odmShell, which inside the
  // apps is the shell's own and says this host is somebody else's server.
  app: false,
  async run(t) {
    const { page, root, ids } = t;
    const card = page.locator(`${root}.lobby-code`).locator("visible=true").first();
    const plates = card.locator(".lobby-sigil");
    const code = async () => (await plates.allTextContents()).join("");
    const cardSays = async (pattern) => pattern.test((await card.innerText()).replace(/\s+/g, " "));
    const tell = (next) => page.evaluate((status) => window.__lobbyShare.tell(status), next);
    const offline = { state: "stopped", url: "", mode: "", lanUrl: "" };

    // ---- a server someone runs: its address is its own, the code shows ----
    await t.open(`/campaigns/${ids.lobbyId}`);
    await eventually(() => card.count(), { timeoutMs: 30_000, label: "the lobby's Room code card" });
    await eventually(async () => (await code()).length >= 6, { label: "the room code on a server's lobby" });
    const roomCode = await code();
    check(!(await card.getByRole("button", { name: "Share online", exact: true }).count()), "a server's lobby offers no Share online switch");

    // ---- the same lobby on a world the app hosts ----
    await page.addInitScript(() => {
      const listeners = new Set();
      let status = { supported: true, state: "stopped", url: "", mode: "", error: "", lanUrl: "" };
      const tell = (next) => {
        status = { ...status, ...next };
        for (const listener of listeners) listener(status);
        return status;
      };
      window.__lobbyShare = { tell };
      window.odmShell = {
        showServers() {},
        share: {
          status: async () => status,
          start: async () => tell({ state: "running", url: "https://play-standin.example", mode: "named" }),
          stop: async () => tell({ state: "stopped", url: "", mode: "" }),
          subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      };
    });
    await t.open(`/campaigns/${ids.lobbyId}`);
    const shareOnline = card.getByRole("button", { name: "Share online", exact: true });
    await eventually(() => shareOnline.count(), { timeoutMs: 30_000, label: "the Share online switch on the card" });

    // Offline: the switch and nothing a friend could try.
    check((await plates.count()) === 0, `the card shows room code ${await code()} while its world is offline`);
    check(!(await cardSays(/Scan to join/i)), "the card shows a QR while its world is offline");
    check(!(await cardSays(/\/join\//i)), "the card shows a join link while its world is offline");
    check(await cardSays(/Not shared online/i), "the card says the world is not shared online");
    await t.shot("offline");

    // On the Wi-Fi alone: the QR and the link reach, a typed code does not.
    await tell({ ...offline, lanUrl: WIFI });
    await eventually(() => cardSays(/Scan to join/i), { label: "the QR once the world answers on the Wi-Fi" });
    check((await plates.count()) === 0, `the card shows room code ${await code()} on the Wi-Fi alone, where no registry knows it`);
    check(await cardSays(/Only friends on your Wi-Fi/i), "the card says who the Wi-Fi address reaches");
    await t.tap(card.getByRole("button", { name: "Share", exact: true }));
    const dialog = page.getByRole("dialog").locator("visible=true").last();
    await eventually(() => dialog.getByRole("button", { name: "Share online", exact: true }).count(), { label: "the invite dialog's own switch" });
    check((await dialog.locator(".lobby-sigil").count()) === 0, "the invite dialog shows the room code on the Wi-Fi alone");
    await page.keyboard.press("Escape");
    await eventually(async () => !(await page.getByRole("dialog").locator("visible=true").count()), { label: "the invite dialog closing" });
    await tell(offline);
    await eventually(async () => !(await cardSays(/Scan to join/i)), { label: "the QR going with the Wi-Fi address" });

    // Shared from the card: the code appears with the address, and goes
    // again with it.
    await t.tap(shareOnline);
    await eventually(() => cardSays(/Shared online/i), { label: "the card saying the world is shared online" });
    await eventually(async () => (await code()) === roomCode, { label: `room code ${roomCode} once the world is online` });
    check(await cardSays(new RegExp(PUBLIC.replace(/[.]/g, "\\."))), "the card names the public address");
    check(await cardSays(/Scan to join/i), "the QR shows while the world is online");
    await untilStill(page);
    await t.shot("online");
    await t.tap(card.getByRole("button", { name: "Stop sharing", exact: true }));
    await eventually(async () => (await plates.count()) === 0, { label: "the room code leaving the card when sharing stops" });
    check(!(await cardSays(/Scan to join/i)), "the QR stays after sharing stops");

    // An app that has not answered yet: no code flashes before the answer.
    await tell({ ...offline, state: "starting" });
    await eventually(() => cardSays(/Opening a public address/i), { label: "the card while the address opens" });
    check((await plates.count()) === 0, "the card shows the room code before the address is up");
  },
};
