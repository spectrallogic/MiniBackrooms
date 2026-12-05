# MiniBackrooms

An isometric pixel survival game in an infinite yellow maze. Everyone wakes in the same junk village. The halls outside do not end, and they are mostly empty. Other players can be in there with you. There is no game server.

**Play:** https://spectrallogic.github.io/MiniBackrooms/

The owner's portfolio links here from https://spectrallogic.github.io/.

The look and the deploy match [League of Peas](https://github.com/spectrallogic/LeagueOfPeas): TypeScript, Vite, a canvas, procedural Web Audio, PeerJS when the networks allow it, and a public MQTT relay when they do not. GitHub Actions publishes the static site.

## How to play

You wake on the carpet in **the Heap**, a starter village nailed together from furniture, kitchens, beds, tents, broken fences, and stop signs. Every player starts there.

Stay alive and walk as far as you can. Score comes from tiles you remember, halls you enter, time you last, distance records, and things you put down. Cosmetics and a few recipes unlock as the score climbs. A bestiary fills in when you actually see a creature.

Three meters:

- **HP** — bites, starvation, and a mind that has hit zero.
- **Food** — drains while you walk, faster if you run. At zero, you starve. Village kitchens never run out. Stand next to a counter and press E.
- **Mind** — drains in the dark, in a brownout, and near the wrong things. The village, a tent, a campfire, and almond water put it back. Low mind makes your steps a little dishonest and can call a doppelganger.

The lights in the wild dip on a slow cycle of a few minutes. The village stays lit. Far from home, some pillars creak and then sink into the carpet. They are not the through-halls, so the maze does not seal itself.

Death drops you on the couch again. You keep your score, your tools, and half your scraps. The other half is on the ground where you fell.

### The village

- Kitchens hand out rations. Take almond water once the ration stack is full.
- Beds and the village tents restore you. Sleeping costs a little food.
- **Carol the Clerk** is the merchant. She does not die. She buys scraps for tickets and sells food, batteries, cloth, wood, tape, metal, a spear, a flashlight, and a tent.
- **Twelve guards** stand just inside every gate. They do not die and they do not run out of ammunition. They shoot anything that is not a person. They will not follow you out.

### Building

Crafting happens in the bag (I). Tents and fires can be placed only past the gates, on open carpet, and they are how you stay out there.

| Recipe | Parts | Needs |
| --- | --- | --- |
| Bandage | 2 cloth | heals |
| Spear | 2 wood, 1 metal | stronger hits |
| Tent | 3 cloth, 2 wood, 1 tape | sleep and calm |
| Campfire | 2 wood, 1 cloth | light and calm, and hounds come closer |
| Glowstick | 1 battery, 1 carpet fiber | a minute of light, after the recipe unlocks |
| Hard tent | 4 cloth, 3 wood, 2 tape, 2 metal | a stronger camp, after the recipe unlocks |

A fire is a choice. It steadies you and shows the hall. Hounds treat it as an invitation. A hard tent slows things that walk into it. The plain tent is the quiet option.

You start with a flashlight, two rations, a battery, and one scrap of cloth. The flashlight drinks batteries outside the village. Select a battery and press E to load it. F toggles the light.

Armor, knives, pipes, and guns are in the halls, and they get rarer and better as you go. In the bag, EQUIP puts the selected piece on your head, body, legs, or hand. Guns need the matching ammo, and a shot is loud. Armor takes the edge off a bite. Carol will sell a knife and pistol rounds. She does not stock rifles.

### Map

The corner map, and the larger map on M, show carpet you have already seen, you, other players, Carol, and the guards. **Monsters are not on the map.** Fog covers halls you have not walked. Explored halls stay dim until you are close enough to see them again.

### Saves

Three slots in this browser (`localStorage`). On the slot screen:

- **Load** continues that bed.
- **New game** clears that slot, then asks for a name and a look.
- **Delete** removes it.

The game writes the slot every few seconds. Settings (volume, reduce flashing) are stored beside the slots, not inside them. A new character gets a random name such as DAMP GREG. You can type over it.

## Controls

Movement is **screen-relative**. W and the top of the stick move toward the top of the diamond, not compass-north. That matches the picture, so the stick does not feel rotated.

A sprint is faster than every creature until you are many chunks past the Heap. Stamina limits the sprint. Farther out, a few things are faster than you or hit hard enough that armor and a weapon matter. Near home you can always walk away, and they give up.

| Desktop | Touch | Action |
| --- | --- | --- |
| WASD or arrows | Left stick | Walk the screen. Push the stick to the edge, or hold Shift, to sprint until stamina runs out. |
| E | USE | Kitchen, bed, tent, Carol, pickups, or the selected pocket item. |
| F | LIGHT | Flashlight. |
| Space | HIT | Fist, or spear if you own one. |
| I | BAG | Pockets and crafting. The halls do not pause their monsters, but you do not take hits while a panel is open. |
| M or the corner map | MAP | Large map. |
| 1–5 | Tap a pocket | Choose the hotbar. |
| Esc | | Pause, bestiary, settings, save and quit. |

The stick shows on touch screens, and after the first touch on a desktop. Movement eases in and stops quickly so halls feel direct.

## Accessibility

The owner has epilepsy. Reduce flashing is **on by default**.

- With it on, fluorescent fixtures are steady and the camera does not shake.
- With it off, a fixture only dims and brightens on its own bulb, by about ten percent, at 0.65 Hz. That is well under three changes a second, and it is never a full-screen flash. Gun muzzles and hit sparks stay off while Reduce flashing is on. Walk cycles stay at two frames a second so the sprites do not strobe.
- The wild brownout is a slow fade over many seconds, twice in a four-minute cycle. The village ignores it.
- Music and sound effects have their own sliders, from the title screen and from pause.

## Monsters

Forty of them. The ring is how many chunks you are outside the village. Zero is home, and nothing is born there. Farther rings add the stranger entries and raise health and bites. A tell is what you should notice before it is on you.

| Monster | Ring | What it does |
| --- | --- | --- |
| Smiler | 2 | Grins in the dark and leaves if your light is on. |
| Hound | 1 | Runs you down. Campfires make it braver. |
| Skin-stealer | 3 | Stands like a person, then it is not. |
| Faceling | 1 | No eyes. It only hates being touched. |
| Partygoer | 4 | If you run, it wants to play. |
| Wretch | 2 | A person who stayed too long. |
| Deathmoth | 2 | Orbits lamps and nibbles. |
| Clump | 5 | Too many limbs. Very patient. |
| Dullard | 1 | Slow, wide, and always in the hall. |
| Howler | 3 | It screams, then it crosses the room. |
| Lurker | 2 | Waits where the hall turns. |
| Crawler | 3 | Low and quick in the corridors. |
| Bacteria | 6 | A cloud that eats at you. |
| Memory worm | 7 | Being near it frays your name. |
| Doppelganger | 8 | Your face, your name, and a worse walk. Low mind can call one earlier. |
| Wallpaper peeler | 3 | It keeps the yellow. It wants yours. |
| Carpet maw | 4 | The stain bites. |
| Fluorescent wisp | 5 | A lamp that follows you. |
| Sign saint | 6 | Walks with a stop sign. Does not stop. |
| Pantry thief | 2 | It wants your food, then it leaves. |
| Bone choir | 7 | Do not stand and listen. |
| Giggle | 4 | Small, fast, and delighted. |
| The Landlord | 9 | Tall enough to scrape the fixture. |
| Static husk | 6 | It skips the space between. |
| Yellow nun | 5 | Calm until your flashlight is on. |
| Drowned suit | 4 | Wet wool. Slow hands. |
| Mannequin | 3 | Moves when you are not facing it. |
| Party host | 8 | The one who invited the others. |
| Moth king | 10 | The lamps answer to it, and out here it is faster than a sprint. |
| Grin mass | 11 | Too many smiles. Light only slows it. |
| Lost janitor | 2 | Drops a battery if you win. |
| Wire nest | 5 | A knot of cable in the corner. |
| Echo | 6 | It walks the path you just walked. |
| Blank face | 4 | A faceling that forgot even the nose. |
| Ceiling drip | 3 | Falls, then follows. |
| Furniture crab | 1 | That chair was not a chair. |
| The Exit | 8 | The sign is a mouth. |
| Red guest | 9 | Out here it is faster than a sprint. |
| Guard mimic | 7 | A guard who does not know you. |
| The Level | 12 | The building grew a body. |

## Creatures

Guards patrol a short loop at their gate, look down the hall, and walk back to the post when the threat is gone. They shoot what they can see. Carol stays at her stall and looks around.

Monsters do not cut through walls. They wander, listen for a sprint or a gun, investigate the last place they heard you, and chase only while they can see you. Stalkers hang back. Ambushers wait. A chase ends. Sight is a straight line through open carpet. Near the Heap their top speed is under a walk. From about nine chunks out, a few are faster than a sprint or tough enough that a hit matters.

The halls are sparse on purpose. Most rooms are carpet, one lamp, and nothing else. A scrap, a gun, or a creature is an event. You should feel alone, and then not.

## Sound

A low fluorescent hum and short synthesized bites are made in the browser with Web Audio. Nothing in the game is a recording of someone else's music. The first tap or key starts the hum, which browsers require.

Each creature calls into a procedural reverb. The call is louder when it is close, panned to the side of the screen it is on, and duller when a wall is between you. The calls are slow. They are not a strobe.

## Multiplayer

Pages is a pile of static files. The shared world is a **public room** on a public MQTT-over-WebSocket broker (HiveMQ, then EMQX if HiveMQ does not answer). PeerJS is tried as a direct WebRTC data channel to the current host. If that channel never opens, the same messages stay on MQTT. This is the same idea as League of Peas, stretched from two players to a crowd.

What is synced, and what is not:

- The maze is a pure function of chunk coordinates and one world seed, so terrain is never sent.
- Each browser is trusted for its own feet, hunger, mind, and bag. This is a cooperative wander, not a ranked match.
- The **host** is the admitted player with the lowest id. The host simulates monsters, guard shots, and drops, and publishes snapshots a few times a second.
- If the host leaves, the next-lowest id picks up the last snapshot and keeps going. There is a hitch.
- Heartbeats on `minibackrooms/lobby` carry presence, score, and a coarse position. Movement and monster snapshots use region topics, `minibackrooms/r/<x>/<y>`, nine at a time around you. A region is a 4 by 4 block of chunks.
- Move rate drops as the room fills: 4 Hz up to 30 players, 2 Hz up to 80, 1 Hz after that.
- **200 players** is the hard cap. The oldest 200 sessions stay. The next arrival is told the rooms are full and plays a private copy of the same maze. A session that stops heartbeating for about five seconds is dropped from the count.

### Tradeoffs

- The public brokers are free, unauthenticated, and rate-limited. Two hundred is a ceiling so the client refuses to grow without bound. A crowded village can still stutter or get disconnected before that, because everyone there shares one region topic. Spreading into the halls helps. Standing in Carol's shop with a hundred other people does not.
- Anyone on that broker can publish on these topic names. They can lie about their position, their score, or (if they win the id sort) about monsters. There is no account and no anti-cheat. Do not type anything into your name that you would not paint on a wall.
- WebRTC to the host is a star, capped at 16 direct guests so one browser does not open 200 peer connections. Everyone else is on MQTT only. A star still makes the host's machine do the monster work for the whole crowd.
- Buildings and picked-up scraps are remembered on your machine. Other people's tents appear while they are connected. A global shared camp would need storage we do not have.
- Host migration can pop a monster a few tiles. Clients lerp snapshots instead of locking a single simulation, because a lockstep of 200 wandering people on a lossy public broker would stall the moment one phone slept.

### How to scale later

The browser simulation is already interest-managed: monsters only exist near players, and chunks are generated on demand. A later version can move that work off the laptop that happened to sort first.

1. Run a dedicated MQTT broker, or a thin WebSocket relay, with a higher message budget and private credentials. Keep the same topics.
2. Shard hosts by region. Each region elects or is assigned one authority. Players only subscribe to the nine regions they can see, which the client already does.
3. Send deltas and a binary payload instead of JSON snapshots. Positions are a handful of numbers.
4. If latency matters more than operational simplicity, put an SFU in front of the WebRTC star, or keep MQTT for presence and use WebRTC only for the people in your region.
5. Add a small storage service for shared buildings, claimed loot, and a durable leaderboard. The static page cannot do that by itself. Until then, the scoreboard is only the people in the room right now, plus the score in your save.

The cap of 200 can stay as a product limit even after the relay is ours. Past that, open another world seed rather than one infinite crowd in one village.

## Develop

```bash
npm install
npm test
npm run dev
```

Tests cover deterministic chunks, the highway having no dead ends, creepy pockets with a single door, sinking pillars, three save slots, crafting and the shop, monster picks, and multiplayer messages: parsing, sequence dedupe, host election, the 200 cap, and ignoring monster snapshots that do not come from the host.

```bash
npm run build
npm run preview
```

The production base path is `/MiniBackrooms/`:

```bash
VITE_BASE=/MiniBackrooms/ npm run build
```

These query strings skip the title screen for screenshots. They do not write a save.

- `?preview=village`
- `?preview=far`
- `?preview=map`
- `?preview=touch`

## Deploy

`.github/workflows/pages.yml` tests, builds, and deploys with GitHub Actions from `main`.

In the repository settings, open **Pages** and set the source to **GitHub Actions** if it is not already. The live site is https://spectrallogic.github.io/MiniBackrooms/.
