# explainer-teaching

## Lesson explainers

**Turns a subject and one sentence about what the viewer should be able to do into a finished lesson video**, written in code and rendered to MP4 with its own soundtrack.

This is the **teaching** one. Sister skills: [`explainer-default`](../explainer-default/README.md) · [`explainer-engaging`](../explainer-engaging/README.md) · [`explainer-high-energy`](../explainer-high-energy/README.md).

| Skill | Style | Default length |
|---|---|---|
| `explainer-high-energy` | Showreel energy. A new idea on every beat. | 15 s |
| `explainer-engaging` | A one-take visual story: one element travelling through the workflow. | 12 s loop |
| `explainer-default` | The calm homepage demo: the product's own interface, filmed up close while it is used. | 60 s |
| `explainer-teaching` | A lesson. One board, built a piece at a time — each part drawn as it is named, an arrow to the next, a worked example with real values, then the whole thing at once. | 90 s |

**What makes it different from the other three.** Those are made to impress; this one is made to be understood, and the two want opposite things. A demo can move continuously because the viewer only has to watch. A learner has to read, and nobody reads a moving frame — so every step here ends in a hold of a second and a half where nothing moves at all, the diagram is built in front of the viewer rather than revealed finished, and nothing appears on screen before it is named. It is also the strictest of the four about invented facts: a demo with a made-up number is marketing, a lesson with one teaches somebody something false.

**Use it:** in Claude Code, run `/explainer-teaching` and answer one short brief: the subject (a source document or URL is best), what the viewer should be able to do by the end, and who is watching. Everything else it decides by itself, and it takes direction if you have any.

**What you get:** `lesson.html` (scrub it live in your browser), a fast draft MP4 to review, then the final 60 fps MP4 with motion blur and audio, plus a silent copy.

**Length:** 45 to 180 seconds, 90 by default. A lesson does not get longer by holding things longer — it gets longer by teaching more of the idea, so the budget table in `SKILL.md` adds steps, the worked example, the common mistake and the edge case as the length grows.

---

Built on the three motion-graphics skills by Bart Slodyczka
([github.com/Barty-Bart/motion-graphics](https://github.com/Barty-Bart/motion-graphics), MIT): the page
contract, the helper functions and the renderer in `SKILL.md` are theirs, unchanged.
The teaching structure and its rules are written for this app.
