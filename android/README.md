# The Android app

The app is a Trusted Web Activity: a small Android package that opens the SGo website full screen in Chrome,
with no browser bar. The game itself is the website, so an update of the site reaches the app at once; the package
changes only when its name, icon or settings do.

Android shows the site without a browser bar only when the site vouches for the app: the file
`/.well-known/assetlinks.json` on the site must name the app's package and the fingerprint of its signing key. The
Worker serves that file from the `ASSETLINKS` variable in `wrangler.jsonc`. Until it matches, the app still works but
shows a thin URL bar at the top. That bar is the sign that the link check failed.

## 1. Deploy the site first

See the main README. The address is `https://redstonego.org`.

## 2. Make the package with PWABuilder (no Android Studio needed)

1. Open <https://www.pwabuilder.com>, enter the site's address, and choose **Package for stores → Android**.
2. Options:
   - Package ID: `io.github.yashamon.sgo` (it can never change once the app is on Google Play)
   - App name: `SGo`, short name: `SGo`
   - Signing key: **Create new**. PWABuilder makes the key and puts it in the download.
3. Download the zip. It holds:
   - `*.aab`, the bundle for Google Play;
   - `*.apk`, for installing on your own phone to test;
   - `signing.keystore` and `signing-key-info.txt`, **the app's signing key and its passwords**;
   - `assetlinks.json`.

**Keep the keystore and its passwords safe and private, with a backup.** Every later version of the package must be
signed with the same key. Do not put them in the code repository.

## 3. Link the site to the app

Put the contents of the downloaded `assetlinks.json` into `wrangler.jsonc`, as one string:

```jsonc
"ASSETLINKS": "[{\"relation\":[\"delegate_permission/common.handle_all_urls\"],\"target\":{\"namespace\":\"android_app\",\"package_name\":\"io.github.yashamon.sgo\",\"sha256_cert_fingerprints\":[\"AA:BB:...\"]}}]"
```

Deploy again (`npx wrangler deploy`) and check that `https://<site>/.well-known/assetlinks.json` shows it.

## 4. Test on your phone

Copy the `.apk` to the phone and open it (allow installing from this source when asked). The app should open with
no URL bar. Play a bot game; then turn on airplane mode, reopen the app, and play again: the page and the nets you
have used are kept on the phone.

## 5. Google Play

1. Create a developer account at <https://play.google.com/console> (a one-time fee of US$25, and an identity check).
2. Create the app: name SGo, free, game.
3. **Play App Signing.** Google signs the published app with its own key. In the console, on the *App integrity* page (App signing),
   copy the **SHA-256 fingerprint of the app signing key** and add it to the
   `sha256_cert_fingerprints` list in `ASSETLINKS`, next to your own key's. Deploy again. Without this, the copy
   installed from Google Play shows the URL bar.
4. Store listing: the texts below, the icon (`web/icons/icon-512.png`), the feature graphic and the phone screenshots
   (`android/store/`).
5. Privacy policy: `https://<site>/privacy.html`.
6. Content rating questionnaire; Data safety form: declare what the privacy page lists. Without an account the server
   stores nothing: the display name a player chooses is shown to other players during online games and is not kept.
   With an account it stores the account name, the passkeys' public keys, the ratings and the saved games.
7. A new personal developer account must run a **closed test with at least 12 testers for 14 days** before it may
   publish. Add the testers' Google accounts (e-mail list) to the closed testing track and upload the `.aab` there.
   After the 14 days, apply for production access in the console.

### Listing texts

Short description (80 characters at most):

> Simultaneous Go: both players move at once. Play strong nets or friends online.

Full description:

> SGo is a board game for two: Go in which both players choose their move at the same moment, and the stones
> land together. When both pick the same point, a q-stone appears: it belongs to nobody, or to the color around it.
>
> - Play the self-play neural nets of the SGo research paper, from beginner to very strong, or Monte Carlo agents.
> - Boards from 5×5 to 19×19.
> - Assisted mode: propose a move, and a coach rates it and shows the opponent's likely replies. It never proposes a
>   move for you.
> - Review a finished game, step through it, and see the coach's analysis of every turn.
> - Play a person online: open a game or join one, with every move sealed before either is shown.
> - An illustrated rules sheet with worked examples.
> - Works offline against the bots. No ads, no tracking; an account is optional. Free and open source (AGPL-3.0).

## Alternative: Bubblewrap

Google's command-line tool makes the same package on your own computer (`npm i -g @bubblewrap/cli`, then
`bubblewrap init --manifest https://<site>/manifest.webmanifest` and `bubblewrap build`). It installs a JDK and the
Android command-line tools on first use. PWABuilder uses Bubblewrap behind the scenes; either is fine.
