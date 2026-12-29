# Quiet room: design and attack review

**DRAFT — REQUIRES REVIEW BY A LICENSED LABOR ATTORNEY BEFORE REAL-WORLD USE**

Status, December 29, 2026: a prototype with made-up people. No outside security review. "Tested" below means an automated test in `test/attacks.test.mjs` or `test/pair.test.mjs` tries the attack and is refused. "Paper only" means the defense is designed but nothing tests it.

## Why change the order

The main app seals names well, but they exist from the first minute, and when the release number is reached the trustees can open them without asking the signers again. Here the anonymous step and the named step are separate choices:

- **A quiet yes** carries no name and has no legal weight. It answers one question: are there enough of us?
- **A signed name** exists only after the goal, only if that person chooses it, and stays sealed until a second number is reached.

## How it works

- **Membership.** Each phone makes its own secret identity. A newcomer is added after a face-to-face handshake: a ticket that lives 60 seconds and works once, and three words that must match on both screens. The first two joins take one member; every later one takes two different members. Each member can help bring in three people a week.
- **Vouching is anonymous too.** The room can check that two different members vouched, not which two.
- **The quiet yes** is a [Semaphore v4](https://github.com/semaphore-protocol/semaphore) proof: "I am in this room and I have not said yes this round." A second yes from the same phone shows up as a repeat and is refused.
- **A yes waits for a crowd.** Your phone holds a yes until the room is as big as the goal, or 15 people, whichever is smaller. See "The early yes" below.
- **Every phone verifies every entry itself.** The server is only a mailbox. It cannot invent a yes, and the room's rules are fixed at the first handshake.
- **Small workplaces.** The mailbox holds every yes until the goal, so phones show only "not yet" or "enough". Larger ones see a rounded number, updated weekly.
- **Names.** Every phone refuses a signed name before the goal. A signed card is sealed to the committee and tied to one member, so it cannot be swapped or doubled. Two of three key holders open the cards, and only once enough are in.
- **Rounds.** Each round starts at zero, so old yeses from people who have left don't count forever.

### The early yes: a hole we found and closed

Every proof says which version of the room it was made against. In versions 0.1.0 and 0.1.1, someone who said yes when only two or three people were in left a proof that pointed at that tiny room. Anyone holding the list could narrow that yes down to those few people, and the founder's own early yes down to the founder. **Those versions did not hide early yeses.**

Since 0.2.0 phones refuse to make a yes or a name card in a room smaller than the crowd size, and refuse to accept one from anybody else. An early yes stays on its owner's phone until there is a crowd. What is left: the crowd is never larger than the room was at that moment, so an early yes in a big workplace hides among 15 or so people, not among everyone.

No blockchain. Its records are permanent and anyone can study them, an employer included. This keeps the useful part, checking without trusting anyone, and leaves nothing public behind.

### A dependency that needs a decision

Rule 9 in `CLAUDE.md` allows only libsodium and Shamir sharing. The anonymous proof needs something neither can do, so this prototype adds `@semaphore-protocol/core`. That is why it lives in its own folder with its own `package.json`: **nothing in the main app changes, and bringing this into the main app would mean changing rule 9 on purpose.**

It also brings a long dependency tree. On December 29, 2026 `npm audit` reports 14 packages with known problems under it. The one that would matter most here, a double-spend bug in snarkjs 0.6.11 and older, is in a copy (0.5.0) used by a developer tool that isn't part of the app. The app itself uses snarkjs 0.7.5, and a test rewrites a yes in the way that bug allowed and checks that it is refused. An outside reviewer should still look at the whole tree.

## Every attack we could think of

| Attack | Defense | Proof | What is left |
|---|---|---|---|
| Studying the earliest yes to see who started it | A yes waits until there is a crowd to hide in | Tested | The crowd is only as big as the room was then |
| Saying yes twice | Each phone gets one yes per round | Tested, including rewritten copies | None found |
| An outsider fakes a yes | Only phones let in face to face can make one | Tested | None found |
| One insider adds fake people | Two different people must vouch | Tested | Two insiders together can add three a week |
| Photo of an invitation | Dies in 60 seconds, works once, words must match | Tested | Someone standing beside you can still be the wrong person |
| Putting up a coworker's name | The people who met them must confirm it | Tested | Both of those people lying together |
| Fake message from the organizers | Two key holders must sign every message | Tested | A text or call outside the app |
| Phishing links and look-alike pages | Ludlow never sends links, so any link is a fake | Paper only | People still click |
| A look-alike app | One official source, with a fingerprint coworkers compare | Paper only | A first person who installs a fake |
| Server swaps in its own keys | The room's rules and the founder's key are fixed at the first handshake | Tested | A founder who is the mole |
| Employer seizes the server | No names, employer or inviter map stored | Tested | Room size, timing, network addresses, and that the first phone let in the second |
| Asking for names early | Every phone refuses names before the goal | Tested | None found |
| One key holder opens names | Needs two of three | Tested | Two key holders together, once enough have signed |
| Swapping keys while two phones pair | The three words cover both phones' keys | Tested | Three words are about 23 bits. See below |
| Reading "yes" or "not now" off a photo of the code | Both answers are locked and exactly the same length | Tested | None found |
| Swapping or doubling a signed card | Each card is tied to one member | Tested | None found |
| Old yeses from people who left | Each round starts at zero | Tested | People who left since the last round |
| Matching network addresses to people | Send through a relay, at random delays | Paper only | Work Wi-Fi still shows the app is in use |
| A tampered phone counts yeses in a small shop | The server holds them all until the goal | Tested | The server itself knows the count, not who |

"None found" is not "none". Please try to break it. Report a serious problem privately, as [SECURITY.md](../../SECURITY.md) says.

## Two phones with cameras

Since 0.2.0 two real phones can run the whole story by scanning codes off each other's screens. Nothing goes over a network. A long message becomes a loop of up to 16 pictures in this test, and the other phone collects them in any order.

What it proves: the handshake, the matching words, the anonymous yes, each phone checking the room for itself, and opening names only with both phones' keys.

What it does not prove:

- **Rosa's phone is also the mailbox here,** so that phone could work out Theo's answer. Its screen never shows it. In a real version a server that knows nobody stands between them.
- **Three words are about 23 bits.** That stops a stranger's guess. It may not stop someone with serious computing power who is also standing there, inside the 60 seconds. `TODO(security review)`: decide whether to use more words or lock in both sides first.
- **The camera was tested with simulated phones,** and the app's two ways of opening a camera were each tested in a desktop browser. No real phone has run it yet.

This adds one dependency, `jsqr` 1.4.0 (Apache-2.0), which reads the codes, and one Android permission, the camera. Pictures are read in memory and never saved.

## The mole

The worst case is a real coworker who reports to the boss. No app can keep a trusted insider out, so the design limits what they carry back.

| Stage | What the mole learns |
|---|---|
| Invited | That an effort exists, and who met them: one or two names |
| In the room | How many phones are in, a rounded number at larger sites, and anyone who chose to show their name |
| Goal reached | At least the goal said yes. In a five-person shop, that is nearly everyone |
| Names being signed | That signing has started, not who signed |
| Names opened | Nothing, unless the mole is a key holder. **A mole who holds a key and has a second key holder's help sees every name** |

So who holds the keys matters more than any code.

## What no app can stop

- **Guessing** in a small shop. Below about 20 people, hiding is weak. In a shop of five it does not really work, and the app says so before anyone starts.
- **Someone you let in** telling the boss it was you. The first person carries the most risk.
- **An unlocked phone,** or someone reading over your shoulder.
- **Illegal firing.** The law may fix it later, but later can be months.
- **Pressure** at home or at work to show your screen.

## Colorado numbers used in the test app

Read on December 29, 2026. `TODO(lawyer)`: confirm every line.

| Stage | The rule | What the prototype aims for |
|---|---|---|
| Quiet yes | No legal weight | 60% of the workplace |
| Signed names | [30% to ask for a federal election](https://www.nlrb.gov/about-nlrb/what-we-do/conduct-elections) | More than half before filing |
| First vote | [A majority of the votes cast](https://www.nlrb.gov/sites/default/files/attachments/basic-page/node-3024/basicguide.pdf) | |
| Second vote, on whether a contract may require everyone to pay toward the union | A majority of everyone eligible, or three-quarters of those voting, whichever is greater (C.R.S. 8-3-108) | 75% of everyone, which passes at any turnout |

- `TODO(lawyer)`: are electronic cards worth it? [A labor board judge recently refused 81 of 82](https://www.employerlaborrelations.com/2026/11/30/cards-on-the-table-nlrb-judge-questions-electronic-proof-of-majority-support) as proof of a majority. Paper cards after the goal may be safer.
- `TODO(lawyer)`: which law covers a very small employer, and how a franchise owner's shops are counted together.
- The second-vote rule may change in 2027. [A repeal passed and was vetoed in 2026](https://leg.colorado.gov/bills/HB26-1005).

## Not done yet

- A run on two real phones. The two-phone version has only met simulated ones.
- Any server. The mailbox here is a class inside the page.
- Rooms over 64 phones, and the big-store and seasonal workplaces.
- A check of the Spanish by a native speaker.
- Running the Android build on a range of real phones.
