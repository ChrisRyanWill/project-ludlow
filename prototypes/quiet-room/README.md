# Quiet room: a prototype for "names only after enough people are in"

> **Do not use this for real organizing.** It is a test version with made-up people. It ships with pretend keys inside it, has had no outside security review and no legal review, and has never been run by real coworkers.

In the main app, joining means giving a name, email and phone at once. They are encrypted, but they exist. This prototype tries a different order: **no name exists anywhere until enough coworkers have said a quiet yes, and then each person chooses.**

1. **Meet.** A coworker lets you in face to face. Both phones show the same three words. After the third person, it takes two coworkers.
2. **Quiet yes.** Your phone proves "someone in this room says yes, once" without saying who.
3. **Goal.** Every phone checks every yes itself, so nobody has to trust a server.
4. **Name.** Once the goal is met, each person decides whether to sign. The button has to be held, so a stray tap can't do it.
5. **Open.** Signed names stay sealed until enough are in. Then two of three key holders open them together.

[DESIGN.md](DESIGN.md) has the reasoning, the attack list, what is tested, what is only on paper, and what no app can stop.

| | | | |
|---|---|---|---|
| ![Home screen](screens/home.png) | ![A quiet yes](screens/quiet-yes.png) | ![Choosing to sign](screens/sign.png) | ![Trying to break it](screens/try-to-break-it.png) |

## Run it

Node 20 or newer. Everything below runs in this folder. Nothing here is part of the main app or its build.

```bash
npm ci --ignore-scripts
npm test                 # 19 tests against the rules in app/src/room.js
npm run pack             # makes the pretend warehouse with real proofs (about a minute)
npm run build            # writes build/assets
```

Then open `build/assets/index.html` in a browser. It makes no network requests.

- `npm run play` plays the sub shop in a real browser and fails on any page error, sideways scrolling or network request. `node test/play.mjs warehouse` and `node test/play.mjs shop es` play the other two.
- `./build-apk.sh` makes an Android app without the Android SDK (Java 17 or newer). Bring your own signing key: set `LUDLOW_KS` to a PKCS12 keystore with the alias `ludlowtest`, and `LUDLOW_KS_PASS_FILE` to a file holding its password. Never commit either one. The first run downloads three build tools from Maven Central.

## What is where

| Path | What it is |
|---|---|
| `app/src/room.js` | Every rule that guards a name. **Start reviewing here.** |
| `app/src/ludlow-crypto.js` | The main app's `shared/crypto.js` as it stands in PR #48, unchanged. It is newer than the copy on `main`. |
| `app/src/main.js` | All the screens, in English and Spanish |
| `test/attacks.test.mjs` | The attack tests |
| `tools/make-pack.mjs` | Makes 43 pretend coworkers with real proofs |
| `zk/` | Semaphore's proving files for rooms of up to 64 phones, from `@zk-kit/semaphore-artifacts` 4.13.0 (MIT). `cd zk && sha256sum -c SHA256SUMS` checks them. |
