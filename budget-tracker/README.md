# Budget tracker

An offline-first family budget app for Android and iPhone. Set a monthly budget by tag, log expenses with the same tags, and see where spending stands against the budget. Data lives on each phone and is shared only with phones in your family, always encrypted.

It is a Progressive Web App (PWA): one code base that installs on both Android and iPhone, works with no connection, and needs no app store or server.

## What it does

- **Tags in groups.** 18 ready-made groups with about 70 sub-tags. Examples: Utilities (Electricity, Gas, Water, Waste & sewage), Phone & internet (Phone network, Broadband, Landline), Food, Transport, Travel (Flight, Hotel…), Leisure, Housing, Health, Education, Kids, Pets, Savings and more. You can rename, recolour, move, archive or add tags, and tag changes sync to the family.
- **Monthly budget by tag.** Tap tags to add budget lines. Budget a whole group, such as Utilities, or split it into sub-tags. Each month's budget carries forward until you change it. You can also enter monthly income to see what is left to allocate, or use "Suggest from last 3 months".
- **Fast expense entry.** Enter an amount, tap a tag chip (recent tags come first), and the date and payer are filled in. Notes are optional.
- **Charts:**
  - A headline that says whether you are on track, over budget, or on course to overspend.
  - Budget-vs-spent bars per tag, with on-track, near-limit and over states. Tap a group to see its sub-tags.
  - A running total through the month, compared with an even path to the budget plus a projection to month end.
  - A six-month trend with each month's budget marked.
  - "Who paid", split by family member.
- **Family sync, no server:** an encrypted update file or message, or a live phone-to-phone link over Wi-Fi.
- **Backup and restore** as a JSON file.

## Install on phones

The files must be served over HTTPS once. After the first open, the app runs fully offline.

1. **Host the folder** on any free static host:
   - **GitHub Pages:** push this folder to a repository, then go to Settings → Pages → Deploy from branch.
   - **Netlify Drop:** drag the folder onto app.netlify.com/drop.
   - **Cloudflare Pages:** create a project and upload this folder.
2. **Android (Firefox):** open the link, then tap the **⋮** menu → **Add app to Home screen** (or **Add to Home screen**) → **Add**. Keep Firefox's "Delete browsing data on quit" setting off, because it would erase the app's data. Other Android browsers have a similar **Install app** or **Add to Home screen** menu item.
3. **iPhone (Safari):** open the link, then tap **Share → Add to Home Screen**. Always use the home-screen icon after that: iOS keeps its data separate from Safari's.

To try it on a computer, run `python3 -m http.server` in this folder and open http://localhost:8000.

**App stores (optional).** Wrap the same files with Capacitor (`npx cap add android` / `npx cap add ios`). That needs Android Studio, or a Mac with Xcode, plus developer accounts.

## Running with no website at all

The website (GitHub Pages) is needed only while a phone installs the app or gets an update. iPhones can install apps only from the App Store or from a website, so this applies to every phone. Once installed, each phone holds a complete copy of the app and runs with no internet and no website.

**Before deleting the repository:**
1. Install the app on every phone and open it once from its home-screen icon while online.
2. On every phone, check **Family → Works without the website?**. It must say **Yes**.
3. Export a backup (**Family → Export backup**) and keep it somewhere safe.

**Then delete it:** in the repository, go to **Settings → General → Danger Zone → Delete this repository**.

**Adding a phone or updating later:** create the repository again with the **same name and the same folder layout**, upload the files, and turn GitHub Pages back on. Install or open the app on the phones while online, then delete the repository again. Keeping the same web address matters, because each phone's data belongs to that address.

While the repository is deleted, a phone may occasionally try to check for an update when it is online. The check fails harmlessly; it sends no data, and the app keeps working.

## How family sync works

1. One phone creates a family. This generates a secret 256-bit family key.
2. Other phones join by scanning that phone's invite QR code or pasting its invite code, ideally in person.
3. Everything that leaves a phone is encrypted with AES-GCM using the family key. Only family phones can read it, so the messenger, cloud drive or Wi-Fi network in between sees only scrambled data.
4. Every record (tag, budget line, expense) carries a timestamp and the id of the device that changed it last. When two copies differ, the newer change wins, and deletes are kept as "tombstones" so they sync too. Updates can arrive in any order, any number of times, and every phone ends up identical. It never creates duplicates and nothing is lost.

## Sync options: offline vs. a dedicated connection

| Option | Needs internet? | Automatic? | Effort | Status |
|---|---|---|---|---|
| **1. Encrypted update file or message.** Pass it by AirDrop, Nearby Share, Bluetooth, USB or any chat app. | No (AirDrop, Nearby Share, Bluetooth) | No, tap to send | None | **Built in** |
| **2. Live phone-to-phone over Wi-Fi or a hotspot.** A WebRTC direct link: each phone scans the other's QR code once, then the phones swap updates. | No (same Wi-Fi, or one phone's hotspot) | Semi: two scans each time | None | **Built in** |
| **3. Bluetooth / Wi-Fi Direct nearby sync.** Phones find each other automatically when close (Android Nearby Connections, Apple Multipeer Connectivity, or a cross-platform SDK such as Ditto). | No | Yes, when near | Needs a native app (Flutter, React Native or Capacitor plugin) | Idea |
| **4. Home hub (dedicated private connection).** A Raspberry Pi, NAS or old laptop at home runs CouchDB (with PouchDB in the app) or a tiny sync endpoint. Phones sync whenever on home Wi-Fi, or from anywhere over a private VPN such as Tailscale or WireGuard. | No at home; VPN when away | Yes | Set up one small device | Idea |
| **5. End-to-end encrypted relay.** A "mailbox" server stores only encrypted packages; phones push and pull when online. Self-hosted, or a cheap host like Cloudflare Workers or Supabase. | Yes, when syncing | Yes | Small server | Idea |
| **6. Platform cloud** (iCloud shared zones, Google Drive app folder). | Yes | Yes | Medium | Not recommended: single-platform, so a mixed Android/iPhone family can't share |

**Recommendation.** Options 1 and 2 cost nothing and keep everything inside the family. If you later want hands-free sync, add option 4 (most private) or option 5 (works from anywhere). The app's merge logic and encryption already fit any transport. A new transport only needs to carry the same encrypted package that "Send update" produces.

**How a live sync goes:** open Family › Sync now on both phones. One taps **Start** and shows a QR code; the other taps **Join** and scans it, then shows its own code; the first phone scans that. Done: about ten seconds, no typing.

**Why it isn't automatic on home Wi-Fi:** a web app can't run in the background, look for other phones on the Wi-Fi, or wait for a phone to call it. Joining the family is once only, but each sync needs both phones open on this screen. Hands-free sync needs option 3 or 4 in the table above: a native app or a home hub.

**Why the camera matters:** to connect without the internet, each phone puts its Wi-Fi address in its code. Firefox and Safari hide that address behind a disguised name that the other phone must look up on the Wi-Fi, and that look-up often fails (Firefox on Android especially). While the camera is on, the browser puts the real address in instead. **The phone that taps Start must allow the camera**; the other phone can paste instead if it has to. Nothing is recorded.

**Tips for live sync:** some routers block devices from seeing each other ("AP/client isolation", common on guest Wi-Fi). If live sync can't connect, turn on one phone's hotspot and join it from the other. Under More options, "connect over the internet" adds a public STUN server, which only helps the two phones find each other; the data stays encrypted and direct.

**Removing a member:** have the remaining phones leave the family, create a new one, and re-invite. This creates a new key, so the old one stops working.

## Security

- **Built-in lockdown rule.** `index.html` carries a Content Security Policy. It makes the browser run only the app's own files, never injected code or scripts from other websites. It also blocks the app from sending data to any website. Family sync is unaffected, because it goes phone to phone or through files you share yourself.
- **The rule can't protect against a hijacked hosting account.** Anyone who controls the repository could edit the rule away, and phones would pick up the changed app. So protect the account that hosts the app: turn on two-factor authentication. If you connect tools such as the Claude GitHub App, give them access to this one repository only, and remove them when you no longer need them.
- **The family invite code is the real key.** Share it only in person or privately, and never put it in the repository.
- **Sandboxed like a website.** The app can't reach photos, contacts, messages, files or other apps. It uses the camera only to read QR codes (and, during Sync now, so the browser shares the phone's Wi-Fi address), and only after you allow it. The picture never leaves the phone and nothing is recorded.

## Ideas to add next

- **Recurring expenses and bill reminders** (rent, phone plan, school fees) that are added automatically each month.
- **Rollover envelopes:** unspent budget carries into next month's tag.
- **Alerts** at 85% and 100% of a tag (local notifications).
- **Annual costs spread monthly** ("sinking funds"), e.g. insurance or festivals.
- **Savings goals** with progress, such as a holiday or an emergency fund.
- **Personal allowances** per family member, such as pocket money envelopes.
- **Receipt photos** kept on the phone and shared in the update file.
- **Quick add:** type "groceries 450" and it is parsed. Auto-tag from the note text, e.g. "Uber" → Taxi.
- **Android SMS or bank-notification parsing** (native app only).
- **CSV / Excel export** for taxes or a spreadsheet.
- **Travel mode** with a second currency and a manual exchange rate.
- **App lock** with PIN or biometrics, and data encrypted at rest.
- **Delta sync**, sending only changes since the last sync with each member, to keep packages small after years of use.
- **Spending heatmap** by day of month and weekday.

## Files

```
index.html            app shell
css/app.css           design (light and dark)
js/store.js           local database, merge rules, default tags, sample data
js/sync.js            family key, encryption, update packages, live Wi-Fi sync, QR
js/charts.js          SVG charts
js/app.js             screens
js/vendor/qrcode.js   QR code generator (MIT, Kazuhiko Arase)
js/vendor/jsqr.js     QR code reader for Firefox and Safari (jsQR 1.4.0, Apache-2.0; licence in jsqr-LICENSE.txt)
sw.js                 offline cache. Bump VERSION when you change files
tools/make-icons.sh   rebuilds the PNG icons from the SVGs with librsvg (no browser needed)
manifest.webmanifest  install info and icons
fonts/                Outfit and Inter (SIL Open Font License)
```

## Limits to know

- While the website is deleted, new phones can't install the app and phones can't update. Put the website back temporarily when you need either.
- The app has no account and keeps no server copy. If a phone is lost before it synced, its unsynced changes are lost. Sync or export a backup now and then.
- Live sync isn't automatic: both phones open Sync now and scan each other's codes, every time. Joining the family is once only.
- The sample data shown on first launch is cleared automatically when you create or join a family.
