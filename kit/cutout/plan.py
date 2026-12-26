"""The story plan laid over the measured voice: what happens at which second.

The plan names lines, never seconds, so the same plan fits every language the film is spoken in. Nothing here
draws, so the sound can be made from it by a Python that has no cairo.
"""
import json

INDOORS = {"home", "kitchen", "bedroom", "office", "shop", "school", "roof", "stage", "plain"}
TREE_OF = {"mango": "mango tree", "coconut": "coconut tree"}


def standing(shots):
    """What stands in each place, for the whole film: a tree is there before its fruit falls, and after."""
    there = {}
    for s in shots:
        here = there.setdefault(s["place"], [])
        falls = [TREE_OF.get(o.get("thing")) for o in s.get("shows", []) if o["kind"] == "fall"]
        for one in [*falls, *(s.get("scenery") or [])]:
            if one and one not in here and not (one in TREE_OF.values() and s["place"] in INDOORS): here.append(one)
    return there


def holder(shot):
    """Whoever holds the umbrella of a shot."""
    return next((p["who"] for p in shot["people"] if p.get("holding") == "umbrella"), None)


def following(shots):
    """Each shot follows on from the one before it in the same place: people keep their sides, do not walk in when they
    are there already, and stay under an umbrella until they step out of it."""
    out, where, order, under, over = [], None, [], set(), None
    for s in shots:
        people = [dict(p) for p in s["people"]]; names = [p["who"] for p in people]
        if s["place"] != where: order, under, over = [], set(), None
        both = [w for w in order if w in names]
        if len(both) > 1:
            slots, by = [i for i, w in enumerate(names) if w in both], {p["who"]: p for p in people}
            for i, w in zip(slots, both):
                if names[i] != w: people[i] = {**by[w], "faces": None}
        hold = holder({"people": people})
        for p in people:
            if p["who"] in order: p["enter"] = None
            p["under"] = bool(hold and p["who"] != hold and (p.get("under") or (hold == over and p["who"] in under)))
        under, gone = {p["who"] for p in people if p["under"]}, set()
        for a in sorted(s.get("acts", []), key=lambda a: (a.get("line", 0), a.get("at", 0))):
            move = a.get("move") or ""
            if move == "under" and hold and a["who"] != hold: under.add(a["who"])
            elif move == "out": under.discard(a["who"])
            elif move.startswith("leave"): gone.add(a["who"]); under.discard(a["who"])
        over, where = hold, s["place"]
        order = [w for w in huddled([p["who"] for p in people], hold, under) if w not in gone]
        out.append({**s, "people": people})
    return out


def huddled(names, hold, under):
    """The names from left to right once those under the umbrella have closed up round whoever holds it."""
    close = [w for w in names if w in under]
    if not hold or not close: return list(names)
    n, at = len(close), names.index(hold)
    mid = max(n//2, min((n + 1)//2, sum(names.index(w) < at for w in close)))
    block = close[:mid] + [hold] + close[mid:]
    rest = [w for w in names if w not in block]; cut = sum(names.index(w) < at for w in rest)
    return rest[:cut] + block + rest[cut:]


def load(plan, timing, words=None):
    p = json.load(open(plan, encoding="utf-8"))
    t = json.load(open(timing, encoding="utf-8"))
    say = json.load(open(words, encoding="utf-8")) if words else {}
    return resolve(p, t, say)


def resolve(plan, timing, say=None):
    say = say or {}
    lines, end = timing["phrases"], timing["duration"]
    last = len(lines) - 1
    line = lambda n: lines[max(0, min(last, int(n)))]
    when = lambda one: line(one.get("line", 0))["start"] + max(0, min(1, one.get("at", 0))) * line(one.get("line", 0)).get("spoken", 1)
    tell = lambda text: say.get(text, text) if text else text
    # The banner of what the film promotes: in front while it is told of, and standing there in that place before and after.
    promo = plan.get("promo"); told = lambda s: bool(promo) and s["from"] <= promo["to"] and s.get("to", s["from"]) >= promo["from"]
    stands = {s["place"] for s in plan["shots"] if told(s)}
    shots, given = [], [s for s in plan["shots"] if s["from"] <= last]
    there = standing(plan["shots"]); given = following(given)
    lying, where = [], None
    for n, s in enumerate(given):
        t0 = 0.0 if n == 0 else line(s["from"])["start"]
        t1 = line(given[n + 1]["from"])["start"] if n + 1 < len(given) else end
        acts = sorted(({**a, "t": min(t1, max(t0, when(a))) - t0} for a in s.get("acts", [])), key=lambda a: a["t"])
        shows = []
        for one in s.get("shows", []):
            t = min(t1 - 0.4, max(t0 + 0.05, when(one))) - t0
            over = line(one["line"])["end"] - t0
            # Words somebody has to read go when their line does; a sign stays up.
            stay = max(t + 1.8, over) if one["kind"] in ("bubble", "thought", "title", "big") else t1 - t0
            shows.append({
                **one, "t": t, "t1": min(t1 - t0, stay) + (0.5 if stay >= t1 - t0 - 0.35 else 0),
                "text": tell(one.get("text", "")), "sub": tell(one.get("sub", "")),
                "items": [tell(i) for i in one.get("items", [])],
            })
        # What falls stays where it fell until the story goes somewhere else.
        if s["place"] != where: lying, where = [], s["place"]
        before = list(lying); lying += [(o["thing"], max(1, min(9, int(o.get("b") or 7)))) for o in shows if o["kind"] == "fall" and o.get("thing") not in ("rain", None)]
        lying = lying[-2:]
        talk = [{"who": l["who"], "a": l["start"], "b": l["start"] + l.get("spoken", l["end"] - l["start"])}
                for l in lines if l.get("who") and t0 - 0.01 <= l["start"] < t1]
        shots.append({**s, "scenery": there[s["place"]], "banner": "front" if told(s) else "back" if s["place"] in stands else None, "lying": before, "n": n, "t0": t0, "t1": t1, "acts": acts, "shows": sorted(shows, key=lambda o: o["t"]), "talk": talk})
    return {**plan, "shots": shots, "duration": end, "frames": timing["frames"]}
