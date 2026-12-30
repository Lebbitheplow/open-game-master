import Link from "next/link";
import { PageSection, PageShell } from "@/components/PageShell";
import { T } from "@/components/T";
import { TranslationNotice } from "@/components/TranslationNotice";

export const metadata = {
  title: "Privacy Policy | Open Game Master",
};

const P = "text-sm leading-6 text-stone-400";
const LIST = "mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-stone-400";
const LINK = "text-amber-200 hover:text-amber-400";

// A bold lead-in at the start of a list item.
function Lead({ k }: { k: string }) {
  return (
    <span className="text-stone-200">
      <T k={k} />
    </span>
  );
}

export default function PrivacyPage() {
  return (
    <PageShell
      glyph="ui-lock"
      title={<T k="Privacy policy" />}
      blurb={<T k="What this server stores, what it never does, and who is responsible for it." />}
      actions={
        <Link href="/" className="text-sm text-amber-200 hover:text-amber-100">
          <T k="Back to Open Game Master" />
        </Link>
      }
    >
      <TranslationNotice />
      <PageSection bodyClassName="space-y-4">
        <p className={P}>
          <T k={"Open Game Master is an open source (MIT licensed), self-hosted application. You run it on your own server, or on your own phone or computer, and your data stays there. The creator of Open Game Master does not collect, sell, or share any user data, and has no access to the data on any server or device running the app. The one exception is described under \"Sharing a world from your device\" below."} />
        </p>
        <p className={P}>
          <T
            k="The {terms} cover who is responsible for what on a given server."
            slots={{
              terms: (
                <Link href="/terms" className={LINK}>
                  <T k="terms of service" />
                </Link>
              ),
            }}
          />
        </p>
      </PageSection>

      <PageSection heading={<T k="What data is stored" />}>
        <p className={P}>
          <T k="Open Game Master stores only the information needed to run your server, in a local database on your machine:" />
        </p>
        <ul className={LIST}>
          <li>
            <T k="Account credentials: the usernames of accounts you create, and salted hashes of their passwords. Passwords are never stored in plain text." />
          </li>
          <li>
            <T k="Content you create: campaigns, characters, and other game data, including any files you upload." />
          </li>
        </ul>
      </PageSection>

      <PageSection heading={<T k="What we do not do" />}>
        <ul className={LIST}>
          <li>
            <T k="No analytics, telemetry, or usage tracking." />
          </li>
          <li>
            <T k="No cookies or tracking technologies." />
          </li>
          <li>
            <T k="No advertising or third-party services." />
          </li>
          <li>
            <T k="No data is sold or shared with any third party, including the creator of Open Game Master. The only things that ever leave your server or device are the optional integrations and the sharing tunnel described below, each of which you or your operator switches on." />
          </li>
        </ul>
      </PageSection>

      <PageSection heading={<T k="The desktop and Android apps" />}>
        <p className={P}>
          <T k="The Open Game Master apps are a shell around this same server. They can run a world on your own device, share it with friends, or connect to a server somebody else runs. Everything a world stores stays in the app's private storage on that device, and is excluded from Android and desktop cloud backups. The apps ask for these device permissions, each only when you use the feature:" />
        </p>
        <ul className={LIST}>
          <li>
            <T
              k="{lead} for voice chat with your party and push-to-talk speech to text. Audio goes directly to the players in your session and, for speech to text, to the server you are connected to. Nothing is recorded."
              slots={{ lead: <Lead k="Microphone" /> }}
            />
          </li>
          <li>
            <T
              k="{lead} to scan a QR invite card. Frames are read on the device and never stored or sent anywhere."
              slots={{ lead: <Lead k="Camera" /> }}
            />
          </li>
          <li>
            <T
              k="{lead} to pair Pixels smart dice so physical rolls reach the game. The app never reads your location; the Bluetooth permission on older Android versions requires a location grant only because that is how Android gates Bluetooth scanning there."
              slots={{ lead: <Lead k="Bluetooth" /> }}
            />
          </li>
          <li>
            <T
              k="{lead} for turn alerts, session reminders, and the persistent notice that your device is hosting a world."
              slots={{ lead: <Lead k="Notifications" /> }}
            />
          </li>
        </ul>
        <p className={`mt-3 ${P}`}>
          <T k="The apps contain no advertising, analytics, or crash reporting, and no tracking identifiers." />
        </p>
      </PageSection>

      <PageSection heading={<T k="Sharing a world from your device" />}>
        <p className={P}>
          <T k="When you tap Share, the app opens an outbound tunnel so friends can reach the world on your device from anywhere. That involves two things the creator of Open Game Master runs, and this is the only place where anything reaches infrastructure that is not yours:" />
        </p>
        <ul className={LIST}>
          <li>
            <T
              k="{lead} is a small service that hands your device a temporary address such as {address}. It sees the port your world listens on and the IP address the request comes from. The IP address is used only to limit how many addresses one network can request per day, and it is stored only as a salted hash that expires within 24 hours. No account, device identifier, or game content is sent to it."
              slots={{
                lead: <Lead k="The tunnel broker" />,
                address: <span className="font-code text-xs">play-CODE.opengamemaster.com</span>,
              }}
            />
          </li>
          <li>
            <T
              k="{lead} carries the tunnel. While your world is shared, traffic between your friends and your device transits Cloudflare's network, encrypted in transit, under {policy}. Cloudflare also answers a single DNS lookup that confirms your new address works."
              slots={{
                lead: <span className="text-stone-200">Cloudflare</span>,
                policy: (
                  <a
                    href="https://www.cloudflare.com/privacypolicy/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={LINK}
                  >
                    <T k="Cloudflare's privacy policy" />
                  </a>
                ),
              }}
            />
          </li>
        </ul>
        <p className={`mt-3 ${P}`}>
          <T k="Stop sharing, and both end. Nothing about the session is kept by the creator of Open Game Master once the temporary address expires." />
        </p>
      </PageSection>

      <PageSection heading={<T k="Optional integrations configured by your server operator" />}>
        <p className={P}>
          <T k="By default the AI Game Master runs on your own hardware and nothing leaves your server. A server operator may optionally enable additional integrations, in which case the relevant data flows to the corresponding provider:" />
        </p>
        <ul className={LIST}>
          <li>
            <T
              k="{lead} If the operator enables it, signing in through Discord shares your Discord username and avatar with your server."
              slots={{ lead: <Lead k="Discord sign-in." /> }}
            />
          </li>
          <li>
            <T
              k="{lead} The server owner can enter an API key for a public AI model provider (for example, OpenAI, OpenRouter or any OpenAI-compatible endpoint) instead of running models on their own hardware. When this is configured, prompts and game content are sent to that provider, and its own privacy policy applies to that data. In the apps, a key you enter for a world on your own device is stored only in that world's database on the device."
              slots={{ lead: <Lead k="Public AI model API keys." /> }}
            />
          </li>
        </ul>
        <p className={`mt-3 ${P}`}>
          <T k="These are choices made by the operator of the server you are using, not by Open Game Master or its creator. If you are unsure which integrations are enabled on your server, ask your operator." />
        </p>
      </PageSection>

      <PageSection heading={<T k="You are the server operator" />}>
        <p className={P}>
          <T k="Because the app is self-hosted, you control who can access your server and the data it holds. You are responsible for keeping your server secure: use strong passwords, keep the software updated, and do not expose the app to the internet without protection (for example, a reverse proxy with TLS). Anyone with access to your database has access to all of the stored data." />
        </p>
      </PageSection>

      <PageSection heading={<T k="Your data, and deleting it" />}>
        <p className={P}>
          <T k="All data belongs to you. You can delete any account, campaign, character, or file at any time from within the app, or delete the entire database from your server. No data is retained anywhere else." />
        </p>
        <p className={`mt-3 ${P}`}>
          <T
            k="To delete your account, open {settings} and choose Delete account. That signs the account out everywhere and erases it, with everything it owns, after the grace period this server has set (the settings page states the number of days; the default is 14). Signing in before then lets you keep it. Messages you wrote at other people's tables stay in their transcripts without your name on them. Accounts are per server: if you play on several, delete on each. A server admin can also erase any account at once from the admin panel."
            slots={{
              settings: (
                <Link href="/settings" className={LINK}>
                  <T k="Account settings" />
                </Link>
              ),
            }}
          />
        </p>
        <p className={`mt-3 ${P}`}>
          <T k="To delete a world hosted on your own device, uninstall the app or clear its storage; the world lives nowhere else." />
        </p>
      </PageSection>

      <PageSection heading={<T k="Reports and blocks" />}>
        <p className={P}>
          <T k="You can report a Game Master passage, a message, or a player from the table, and block a player so their messages are hidden from you and neither of you can contact the other. Reports are stored on this server with a copy of the reported text and go to this server's admins, who are the only moderators: there is no central service behind the app." />
        </p>
      </PageSection>

      <PageSection heading={<T k="Changes to this policy" />}>
        <p className={P}>
          <T k="This policy is part of the open source project and changes only when the code changes. You can review the current version and its history in the project repository at any time." />
        </p>
      </PageSection>

      <PageSection heading={<T k="Developer and contact" />}>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-stone-400">
          <li>
            <T
              k="{lead} lebbi, publishing as Open Game Master. An independent open source project, MIT licensed."
              slots={{ lead: <Lead k="Developer:" /> }}
            />
          </li>
          <li>
            <Lead k="Privacy contact:" />{" "}
            <a href="mailto:lebbitheplow@proton.me" className={LINK}>
              lebbitheplow@proton.me
            </a>
          </li>
          <li>
            <T
              k="{lead} {policy}, which also covers the desktop and Android apps."
              slots={{
                lead: <Lead k="Canonical policy:" />,
                policy: (
                  <a
                    href="https://opengamemaster.com/privacy/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={LINK}
                  >
                    opengamemaster.com/privacy
                  </a>
                ),
              }}
            />
          </li>
        </ul>
        <p className={`mt-3 ${P}`}>
          <T
            k="Questions about the data on {this} server go to its operator, who holds it. Questions about the software, or a privacy request the operator cannot answer, go to the address above or the project repository:"
            slots={{
              this: (
                <em>
                  <T k="this" vars={{ context: "privacy.this-server" }} />
                </em>
              ),
            }}
          />
        </p>
        <p className="mt-2 text-sm leading-6">
          <a
            href="https://github.com/Lebbitheplow/open-game-master"
            target="_blank"
            rel="noopener noreferrer"
            className={LINK}
          >
            github.com/Lebbitheplow/open-game-master
          </a>
        </p>
      </PageSection>
    </PageShell>
  );
}
