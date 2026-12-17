# Sharing to socials and Discord

Players share what happened at their table: a picture, a line of story, a
fight, a character, a map, a handout, a homebrew creature, a PDF. This page
is the code map for that, the rules every share keeps, and the steps for
making something new shareable.

## What a share is

A share is the real picture or file, never a link to a page on the server.
Most servers are on a home network, so a link would lead nowhere; a picture
or a PDF works on every platform and every server.

Pressing **Share** opens one dialog (`src/components/share/ShareDialog.tsx`):

- a preview of the exact picture (or the file's name and size);
- **Title** (optional): drawn on the picture and the first line of the post;
- **Tags** (optional): chips that go in the post's text, never on the
  picture, with suggestions to tap (`SUGGESTED_TAGS`, never a trademarked
  game name);
- **Post / Story / Wide**: 4:5 for a feed, 9:16 for a phone story, 1.91:1
  for a link preview (pictures only);
- **Share** (the phone app's share sheet, or the browser's where it can
  share files);
- **Post to**: a tile for X, Facebook, Reddit, Bluesky, Threads,
  Instagram, TikTok, Discord, WhatsApp, Telegram, Mastodon and email
  (`src/lib/share/social-logic.ts`, after Diskovarr's share targets). A web
  composer takes text and never a picture, so one press opens the
  platform's composer with the caption written in and, in the same press,
  puts the picture on the clipboard to paste (or saves it where the browser
  cannot copy a picture), and the dialog says which. Instagram and TikTok
  have no web composer: they take the picture through the share sheet, or a
  saved file and the copied caption. Mastodon asks for the player's own
  server once. The phone app shows its share sheet instead of the tiles,
  since the sheet lists every app on the phone with the picture attached;
- **Save**, **Copy picture** (where the browser can), **Copy caption**, and
  **Send to our Discord** when the campaign has a channel.

Every share carries a quiet credit: a small "Made with Open Game Master"
mark in a corner of the picture, the link to opengamemaster.com at the end
of the caption, the credit (and, when a picture on it came from the image
generator, the IPTC "made with AI" marker) in the PNG's own metadata, a
clickable footer line on every page of a PDF, and a closing link in the
story exports.

## Code map

| Piece | File |
| --- | --- |
| Card layout (pure, tested) | `src/lib/share/card-logic.ts` |
| What each kind of card says (pure, tested) | `src/lib/share/specs-logic.ts` |
| Caption, tags, file names (pure, tested) | `src/lib/share/caption-logic.ts` |
| PNG credit and AI marker (pure, tested) | `src/lib/share/png-text-logic.ts` |
| Drawing a card on a canvas (browser) | `src/lib/share/card-render.ts` |
| The platforms and their composer links (pure, tested) | `src/lib/share/social-logic.ts` |
| The platforms' marks | `src/components/share/SocialMark.tsx` |
| Share sheet, platform tiles, save, clipboard, Discord (browser) | `src/lib/share/deliver.ts` |
| The dialog, and the hook a surface uses | `src/components/share/ShareDialog.tsx`, `useShare.tsx` |
| The campaign a card comes from | `src/components/share/share-context.tsx` (provided by `SessionView.tsx`) |
| The message-menu row | `src/components/share/share-action.tsx` |
| PDF credit | `src/lib/pdf/credit.ts` |
| Battle map picture | `src/app/campaigns/[campaignId]/mapShare.ts` |
| Discord channel, recap and posts (server) | `src/lib/discord/`, `src/app/api/campaigns/[campaignId]/discord/` |
| The phone app's share sheet | `odmShell.shareFile` (`src/lib/shell-host.ts`; the client repo's `mobile/src/share-file.ts`) |
| Tests | `scripts/test-share-card.mjs`, `scripts/test-discord-*.mjs` |

Cards are drawn in the browser on purpose: the app's fonts are loaded there,
every script a player writes (Chinese, Russian) falls back to a system face
there, and a map is already a canvas there. Pictures are fetched as bytes
and decoded, never drawn from an `<img>` of another origin, so the canvas
stays readable in the apps, whose native screens talk to a host on another
origin.

## What can be shared today

| Thing | Where the Share button is |
| --- | --- |
| A GM passage (or the selected part of it) | the passage's actions |
| A player's line | the line's actions |
| Any enlarged picture (scenes, area maps, portraits) | the picture's lightbox |
| A character (or a fallen character's epitaph) | the sheet dialog, the character page's menu |
| A character's PDF | the sheet dialog, the character page's menu |
| A fight | the "After the fight" card |
| A level gained | the level-up dialog's last step |
| A rare or legendary find | the loot reveal |
| A natural 20 or natural 1 | the roll card |
| A handout or lore entry the whole party can read | the entry's menu |
| A chapter | the chapter in the Story tab |
| A homebrew monster | the workshop bestiary's menu |
| The battle map (as this player has explored it) | the board's header |
| The region map | beside the zoom buttons |

## Rules every share keeps

These hold without a setting; a new kind of share keeps them too.

1. **A card shows only what the person sharing can already see.** Build the
   spec from what their screen has: a player's battle map is the terrain
   they were sent (blanked outside what they explored), a handout is shared
   only when the whole party can read it, and `:::secret` blocks, whispers,
   secret rolls, GM notes and private sheet fields (notes, hopes) never
   reach a spec.
2. **Characters by their names, never players by theirs.** Any character
   at the table may appear on anyone's card; a username, an email or a
   server address never does.
3. **Someone else's art is not shared as a file.** A map on an imported
   backdrop is not offered; a picture painted here or generated is.
4. **No trademarked game names** in anything the app writes on a card or
   suggests as a tag.
5. **The credit stays quiet**: the corner mark, the caption's last line,
   the metadata. Never a banner over the picture.

## Making something new shareable

Most new features make something a player will want to show off. When yours
does, give it a Share button in the same change:

1. Add a builder to `src/lib/share/specs-logic.ts` that turns what the
   screen already has into a `CardSpec` (eyebrow, heading, optional
   picture or portrait, body, stats or lines, footnote). Keep it pure and
   hand it only what the viewer can see.
2. Add a case to `scripts/test-share-card.mjs`: the card says what it
   should, and nothing it should not.
3. On the surface, `const { share, dialog } = useShare()`, render `dialog`
   once, and call `share({ kind: "card", label, spec, sources, campaignId })`
   from the button. `sources` maps the spec's picture keys to a URL on this
   host or a canvas the page painted. Inside a campaign,
   `useShareCampaign()` gives the campaign's name and id.
4. A file (a PDF export, a one-shot, a world pack's cover sheet) is
   `share({ kind: "file", label, extension: "pdf", make })`; call
   `addPdfCredit(doc, font)` in the builder so it carries the credit.
5. Put the button where the thing is shown, labelled "Share" with the
   `system-share` glyph, and add a row to the table above.

## Discord

A GM pastes a Discord channel webhook in the campaign's settings. The
address is kept on the server only (never in a snapshot, a stream event, a
report bundle or a cloned campaign), only `discord.com/api/webhooks/...`
addresses are accepted, and every post allows no mentions. When a session
ends, the server posts a recap of that session (written by the story model
from the party-safe recap material, or built from the session's chapters
and events when there is no model), with its highlights and up to two of its
pictures. Any member can send a share card or PDF to the channel from the
share dialog.
