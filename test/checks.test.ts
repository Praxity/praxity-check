import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { type Browser, chromium, type Page } from "playwright";
import packageJson from "../package.json" with { type: "json" };
import {
	altTextQuality,
	audioAutoplay,
	darkSchemeVisuals,
	focusIndicators,
	focusNotObscured,
	interactionChecks,
	instrumentShadowRoots,
	keyboardWalk,
	keyboardScrollableRegions,
	linkTextQuality,
	localResources,
	nonTextContrast,
	pauseStopHide,
	reflow,
	runAxe,
	scopeCoverage,
	settle,
	stateContrast,
	textScale,
	textSpacing,
	triage,
	UNIQUE_SELECTOR,
	describeUnavailableFrames,
} from "../src/checks.ts";
import { serve, type StaticServer } from "../src/serve.ts";


const BROKEN = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Positive controls</title>
<style>
	button:focus { outline: 3px solid #005fcc; }
	#no-indicator { border: 1px solid #333; background: #eee; }
	.answers button:focus { outline: none; box-shadow: none; transform: translateX(0); }
	#wide { width: 900px; background: #ddd; }
	#clipped { font: 16px Arial, sans-serif; height: 20px; overflow: hidden; width: 160px; }
	#clipped-x { font: 16px Arial, sans-serif; overflow-x: hidden; white-space: nowrap; width: 180px; }
	#scrollable-menu { height: 20px; overflow: hidden auto; width: 200px; }
	#grown-clip { height: 40px; overflow: hidden; width: 200px; font: 16px/1.1 Arial, sans-serif; }
	#grown-clip div { overflow-y: auto; }
</style></head>
<body>
<h1>Positive controls</h1>
<button id="ok-indicator">Has the browser default ring</button>
<div class="answers"><button id="no-indicator">Suppressed focus ring</button></div>
<div id="wide">Text in a fixed 900px container that cannot reflow to 320px.</div>
<div id="clipped">fit fit fit fit fit fit fit</div>
<div id="clipped-x">iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii</div>
<div id="scrollable-menu">Scrollable menu text remains reachable vertically.</div>
<div id="grown-clip"><div>An auto region that grows<br>with its text still clips</div></div>
<img src="a.png" alt="{{imageAlt}}">
<img src="b.png" alt="IMG_4021.jpg">
</body></html>`;

const MOUSE_ONLY_BROKEN = `<!doctype html><html lang="en"><head><title>Mouse only</title></head><body>
<h1>Mouse only</h1><div id="mouse-only">Open lesson</div>
<script>document.getElementById("mouse-only").addEventListener("click", () => document.title = "opened");</script>
</body></html>`;

const MOUSE_ONLY_CLEAN = `<!doctype html><html lang="en"><head><title>Keyboard control</title></head><body>
<h1>Keyboard control</h1><button id="keyboard-control">Open lesson</button>
<figure><div role="img" aria-label="Bar chart"><div id="chart"><canvas></canvas></div></div><table><tr><th>Category</th><th>Value</th></tr><tr><td>A</td><td>1</td></tr></table></figure>
<script>
document.getElementById("keyboard-control").addEventListener("click", () => document.title = "opened");
document.getElementById("chart").addEventListener("click", () => {});
</script>
</body></html>`;

const SHORTCUT_BROKEN = `<!doctype html><html lang="en"><head><title>Shortcut</title></head><body><h1>Shortcut</h1>
<script>document.addEventListener("keydown", (event) => { if (event.key === "x") document.title = "shortcut"; });</script>
</body></html>`;

const SHORTCUT_CLEAN = `<!doctype html><html lang="en"><head><title>Modified shortcut</title></head><body><h1>Modified shortcut</h1>
<script>document.addEventListener("keydown", (event) => { if (event.ctrlKey && event.key === "x") document.title = "shortcut"; });</script>
</body></html>`;

const MOTION_BROKEN = `<!doctype html><html lang="en"><head><title>Motion</title><style>
@keyframes drift { to { transform: translateX(20px); } }
#animation, #preloader { animation: drift 6s infinite; }
#transition { transition: transform 10s linear; }
.carousel > div { display: inline-block; }
</style></head><body><h1>Motion beside content</h1>
<div id="animation">Long animation</div>
<div id="transition">Long transition</div>
<marquee id="marquee">Endless news ticker</marquee>
<div id="carousel" class="carousel" data-bs-ride="carousel"><div>Slide one</div><div>Slide two</div></div>
<div id="preloader" aria-busy="true" role="progressbar">Loading</div>
<script>const moving = document.getElementById("transition"); moving.getBoundingClientRect(); moving.style.transform = "translateX(20px)";</script>
</body></html>`;

const MOTION_CLEAN = `<!doctype html><html lang="en"><head><title>Controlled motion</title><style>
@keyframes drift { to { transform: translateX(20px); } }
#animation { animation: drift 6s infinite; }
</style></head><body><h1>Controlled motion</h1><div id="animation">Long animation</div>
<button id="pause">Pause animation</button>
<script>document.getElementById("pause").addEventListener("click", () => document.getElementById("animation").getAnimations().forEach((animation) => animation.pause()));</script>
</body></html>`;

const POINTER_BROKEN = `<!doctype html><html lang="en"><head><title>Pointer down</title></head><body><h1>Pointer down</h1>
<form id="form"><button type="submit">Submit</button></form><button id="pointer-down">Buy now</button>
<script>document.getElementById("pointer-down").addEventListener("pointerdown", () => document.getElementById("form").requestSubmit());</script>
</body></html>`;

const POINTER_CLEAN = `<!doctype html><html lang="en"><head><title>Pointer up</title></head><body><h1>Pointer up</h1>
<button id="pointer-up">Buy now</button><script>document.getElementById("pointer-up").addEventListener("click", () => document.title = "bought");</script>
</body></html>`;

const INTERACTION_BROKEN = `<!doctype html><html lang="en"><head><title>Interaction defects</title></head><body>
<h1>Interaction defects</h1><div>Decorative text</div><div>Open lesson</div>
<form id="purchase"><button type="submit">Submit order</button></form><button>Buy now</button>
<script>
const divs = document.querySelectorAll("div");
divs[1].addEventListener("click", () => document.title = "opened");
const buttons = document.querySelectorAll("button");
buttons[1].addEventListener("pointerdown", () => document.getElementById("purchase").requestSubmit());
document.addEventListener("keydown", (event) => { if (event.key === "x") document.title = "shortcut"; });
</script></body></html>`;

const INTERACTION_CLEAN = `<!doctype html><html lang="en"><head><title>Conforming interactions</title></head><body>
<h1>Conforming interactions</h1><button>Open lesson</button><button>Buy now</button>
<script>
const buttons = document.querySelectorAll("button");
buttons[0].addEventListener("click", () => document.title = "opened");
buttons[1].addEventListener("click", () => document.title = "bought");
document.addEventListener("keydown", (event) => { if (event.ctrlKey && event.key === "x") document.title = "shortcut"; });
</script></body></html>`;

const SCOPE_PARTIAL = `<!doctype html><html lang="en"><head><title>Partial scope</title></head><body>
<h1>Visible content</h1><iframe title="Embedded exercise" srcdoc="<button>Frame control</button>"></iframe><iframe title="Sandboxed exercise" sandbox srcdoc="<button>Unavailable control</button>"></iframe><div id="host"></div><div id="closed-host"></div>
<script>
document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<button>Shadow control</button>";
document.getElementById("closed-host").attachShadow({ mode: "closed" }).innerHTML = "<button>Closed shadow control</button>";
</script>
</body></html>`;

const SCOPE_CLEAN = `<!doctype html><html lang="en"><head><title>Complete scope</title></head><body>
<h1>Visible content</h1><iframe title="Decoration" srcdoc="<p>No controls</p>"></iframe><div id="host"></div>
<script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<span>No controls</span>";</script>
</body></html>`;

const CONTROLS = (count: number) => `<!doctype html><html lang="en"><head><meta name="color-scheme" content="light dark"><title>${count} controls</title></head><body>
<h1>Controls</h1>${Array.from({ length: count }, (_, i) => `<button id="b${i}">Control ${i}</button>`).join("")}
</body></html>`;

const HIDDEN_FIRST = `<!doctype html><html lang="en"><head><title>Hidden controls first</title></head><body>
<h1>Hidden controls first</h1>${Array.from({ length: 60 }, (_, i) => `<button style="display:none">Hidden ${i}</button>`).join("")}<button id="next">Next</button>
</body></html>`;

const REPEATED_BLOCKS = `<!doctype html><html lang="en"><head><title>Repeated blocks</title></head><body>
<h1>Repeated blocks</h1>${Array.from({ length: 60 }, (_, i) => `<button>Control ${i}</button>`).join("")}
<section data-block-id="q"><button>First answer</button></section><section data-block-id="q"><button>Second answer</button></section>
</body></html>`;

const SCOPE_FRAMES = `<!doctype html><html lang="en"><head><title>Frame sources</title></head><body>
<h1>Frame sources</h1>
<iframe title="Outer" srcdoc="<iframe title='Inner' srcdoc='<select><option>A</option></select>'></iframe>"></iframe>
<iframe title="Broken" sandbox src="https://"></iframe>
<iframe title="Inline data" src="data:text/html,${"x".repeat(100_050)}"></iframe>
</body></html>`;

const STATE_UNREACHED = (pad: string, tail: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Unreached states</title>
<style>body { background: #fff; } .inert { pointer-events: none; } .gradient { background: linear-gradient(#036, #69c); color: #fff; }
#dim { color: #005ea8; } #dim:hover, #dim:focus { color: #b7b7b7; }</style></head><body><h1>Unreached states</h1>${pad}${tail}<button id="next">Next</button></body></html>`;

const SCOPE_AXE = `<!doctype html><html lang="en"><head><title>Axe nested scope</title></head><body>
<h1>Visible content</h1><iframe title="Embedded exercise" srcdoc="<button></button>"></iframe><div id="host"></div>
<script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<button></button>";</script>
</body></html>`;

const SPACING_CLEAN = `<!doctype html><html lang="en"><head><title>Spacing controls</title><style>
#image-only { width: 100px; height: 30px; overflow: hidden; }
#image-only img { width: 100px; height: 100px; }
#already-clipped { width: 120px; height: 20px; overflow: hidden; }
#scrollable { width: 120px; height: 20px; overflow-y: auto; }
#panel { width: 200px; height: 200px; overflow: hidden; display: flex; flex-direction: column; }
#panel-scroll { flex: 1; min-height: 0; overflow-y: auto; }
#panel-scroll p { margin: 0 0 8px; font: 16px/1.2 sans-serif; }
</style></head><body><h1>Spacing controls</h1>
<div id="panel"><div>Transcript</div><div id="panel-scroll"><p>First line.</p><p>Second line.</p><p>Third line.</p><p>Fourth line.</p><p>Fifth line.</p></div></div>
<div id="image-only"><img alt="Blue square" src="a.png"></div>
<div id="already-clipped">This text is already much too long for its fixed box before spacing changes.</div>
<div id="scrollable">This text remains available by vertical scrolling after spacing changes.</div>
</body></html>`;

const TEXT_SCALE_BROKEN = `<!doctype html><html lang="en"><head><title>Text scale</title>
<meta name="text-scale" content="scale"><style>#scale-clip{font-size:1rem;line-height:1.5;height:30px;overflow:hidden}</style>
</head><body><div id="scale-clip">Text doubles.</div></body></html>`;

const DARK_BROKEN = `<!doctype html><html lang="en"><head><title>Dark contrast</title>
<meta name="color-scheme" content="light dark"><style>
body{background:#fff;color:#111}@media(prefers-color-scheme:dark){body{background:#111;color:#777}}
</style></head><body><p id="dark-contrast">This text disappears in the declared dark presentation.</p></body></html>`;

const SETTLE_DELAYED = `<!doctype html><html lang="en"><head><title>Delayed render</title></head><body>Loading…
<script>setTimeout(() => { document.body.innerHTML = "<main><h1>Ready</h1><button>Begin lesson</button></main>"; }, 700);</script>
</body></html>`;

const SETTLE_STABLE = `<!doctype html><html lang="en"><head><title>Stable render</title></head><body><main><h1>Ready</h1></main></body></html>`;

const SETTLE_CHANGING = `<!doctype html><html lang="en"><head><title>Changing render</title></head><body><h1>Loading</h1>
<script>setInterval(() => document.body.append(document.createElement("span")), 100);</script></body></html>`;

const LINK_TEXT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Links</title></head><body>
<h1>Links</h1>
<p>Book a tour, <a href="/tours">click here</a>. For parking, <a href="/parking">Click Here.</a></p>
<p><a href="/a">Apply</a> for undergraduate study, or <a href="/b">Apply</a> for postgraduate study.</p>
<p><a href="/good">Book a campus tour</a>, and <a href="/x" aria-label="Download the 2026 prospectus">click here</a>.</p>
</body></html>`;

const SIBLING_INDICATOR = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sibling ring</title>
<style>
	.sr-only { position: absolute; width: 1px; height: 1px; opacity: 0; }
	/* The custom-checkbox pattern: the input's own ring is suppressed and the only
	   indicator is drawn on the adjacent label. */
	#opt:focus-visible { outline: none; box-shadow: none; }
	#opt:focus-visible + label::before { outline: 3px solid #0b5fff; outline-offset: 2px; }
	#opt + label::before { content: "\\2610"; display: inline-block; width: 1em; }
	#dead:focus-visible { outline: none; box-shadow: none; }
	#dead { position: absolute; width: 1px; height: 1px; opacity: 0; }
</style></head><body><h1>Sibling ring</h1>
<p><input type="checkbox" id="opt" class="sr-only"><label for="opt">Has a sibling ring</label></p>
<p><input type="checkbox" id="dead"><label for="dead">Has no ring anywhere</label></p>
</body></html>`;

const TRAP = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Trap</title></head>
<body><h1>Trap</h1>
<button id="a">First</button><button id="b">Trapped</button><button id="c">Never reached</button>
<script>
	document.getElementById("b").addEventListener("keydown", (e) => {
		if (e.key === "Tab") { e.preventDefault(); document.getElementById("b").focus(); }
	});
</script>
</body></html>`;

const LOW_COMPONENT_CONTRAST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Low control contrast</title>
<style>body { background: #fff; } input { appearance: none; background: #fff; border: 2px solid oklch(0.75 0 0); }</style>
</head><body><label for="field">Search</label><input id="field"></body></html>`;

const LOW_GRAPHIC_CONTRAST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Low graphic contrast</title>
<style>body { background: #fff; }</style></head><body>
<svg role="img" aria-label="Upward trend" width="100" height="100"><path id="trend" d="M10 90 L50 50 L90 10" fill="none" stroke="#aaa" stroke-width="4"/></svg>
</body></html>`;

const SVG_LINE_CONTRAST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Marks on lines</title>
<style>
main { --surface: #fcfcfb; --ink: #0b0b0b; --muted: #6b6a65; background: var(--surface); }
line { stroke: var(--muted); stroke-width: 5; stroke-linecap: butt; }
.dot { fill: var(--ink); } .ring { fill: none; stroke: var(--ink); stroke-width: 1.5; }
</style></head><body><main><svg width="220" height="80" role="img" aria-label="Pages along a line">
<line x1="10" y1="60" x2="60" y2="30"/><line x1="60" y1="30" x2="110" y2="20"/>
<line x1="110" y1="20" x2="160" y2="30"/><line x1="160" y1="30" x2="210" y2="60"/>
<circle class="dot" cx="35" cy="45" r="2"/><circle class="ring" cx="85" cy="25" r="2"/>
<circle class="dot" cx="135" cy="25" r="2"/><circle class="ring" cx="185" cy="45" r="2"/>
<circle id="stroke-match" fill="#6b6a65" cx="45" cy="39" r="2"/>
<circle id="low-contrast" fill="#e1e0d9" cx="35" cy="37" r="2"/>
</svg></main></body></html>`;

const GOOD_NON_TEXT_CONTRAST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Good non-text contrast</title>
<style>
body { background: #fff; }
#field, #inactive { appearance: none; background: #fff; border: 2px solid #595959; }
#inactive { border-color: #aaa; }
.glyph-control { appearance: none; background: #fff; border: 2px solid #ddd; color: #595959; }
</style>
</head><body><label for="field">Search</label><input id="field"><input id="inactive" disabled aria-label="Inactive control"><input aria-label="Browser default control">
<button class="glyph-control">Sort</button>
<button class="glyph-control" aria-label="Move up">↑</button>
<button class="glyph-control" aria-label="Move up"><svg width="16" height="16" aria-hidden="true"><path d="M2 10 L8 4 L14 10" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>
<svg role="img" aria-label="Upward trend" width="100" height="100"><path d="M10 90 L50 50 L90 10" fill="none" stroke="#595959" stroke-width="4"/></svg>
<svg role="img" aria-label="Company logo" width="100" height="100"><path d="M10 90 L50 50 L90 10" fill="none" stroke="#aaa" stroke-width="4"/></svg>
</body></html>`;

const OBSCURED = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Obscured focus</title>
<style>body { margin: 0; } header { position: fixed; inset: 0 0 auto; height: 80px; background: #fff; z-index: 2; } button { position: absolute; top: 20px; left: 20px; }</style>
</head><body><header>Sticky header</header><button id="covered">Covered control</button></body></html>`;

const PARTLY_OBSCURED = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Partly obscured focus</title>
<style>body { margin: 0; } header { position: fixed; inset: 0 0 auto; height: 40px; background: #fff; z-index: 2; } button { position: absolute; top: 30px; left: 20px; }</style>
</head><body><header>Sticky header</header><button id="visible">Partly visible control</button></body></html>`;

const STATE_CONTRAST_BROKEN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>State contrast</title>
<style>
body { background: #fff; }
#practice { color: #005ea8; }
#practice:hover, #practice:focus { color: #b7b7b7; outline: 3px solid #ddd; }
</style></head><body><h1>State contrast</h1><a id="practice" href="#practice">Open practice set</a></body></html>`;

const STATE_CONTRAST_CLEAN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>State contrast</title>
<style>
body { background: #fff; }
#practice, #practice:hover, #practice:focus { color: #005ea8; }
#practice:hover, #practice:focus { outline: none; box-shadow: 0 0 0 2px #fff, 0 0 0 4px oklch(0.48 0.16 265); }
</style></head><body><h1>State contrast</h1><a id="practice" href="#practice">Open practice set</a></body></html>`;

const STATE_CONTRAST_BROWSER_DEFAULT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Browser focus ring</title></head>
<body><h1>Browser focus ring</h1><a id="default-link" href="#default-link">Open practice set</a></body></html>`;

const HIDDEN_RADIO_RING = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Chart or table</title>
<style>
body { background: #161a21; color: #fafbfc; }
label { display: inline-block; padding: 12px; background: #c6f55c; color: #161a21; }
input { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
input:focus-visible { outline: 2px solid #c6f55c; }
@media (prefers-color-scheme: dark) { label:has(input:focus-visible) { outline: 2px solid #fafbfc; outline-offset: 2px; } }
</style></head><body><label><input id="chart" type="radio" name="view" checked>Chart</label></body></html>`;
const HIDDEN_RADIO_NO_RING = HIDDEN_RADIO_RING.replace("outline: 2px solid #fafbfc", "outline: none");

const SCROLL_BROKEN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Scrollable region</title>
<style>#lesson { height: 60px; overflow-y: auto; width: 240px; }</style></head><body><h1>Lesson</h1>
<div id="lesson">One<br>Two<br>Three<br>Four<br>Five<br>Six<br>Seven<br>Eight</div></body></html>`;

const SCROLL_CLEAN = SCROLL_BROKEN.replace('id="lesson"', 'id="lesson" tabindex="0" aria-label="Lesson transcript"');

const SCROLL_REACTIVE = SCROLL_CLEAN.replace("</body>", `<script>
new MutationObserver(() => document.getElementById("lesson")?.removeAttribute("data-praxity-check-scroll-id"))
	.observe(document.getElementById("lesson"), { attributes: true });
</script></body>`);

const SCROLL_GLOBAL_SHORTCUT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Scroll shortcut</title>
<style>#lesson { overflow-x: auto; width: 120px; white-space: nowrap; } #wide { display: inline-block; width: 300px; }</style>
</head><body><h1>Lesson</h1><div id="lesson"><button>Collapse sidebar</button><span id="wide">Wide lesson</span></div>
<script>document.addEventListener("keydown", (event) => { if (event.key === "ArrowRight") location.hash = "next"; });</script></body></html>`;

const AUDIO_BROKEN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Autoplay audio</title></head><body>
<h1>Lesson</h1><audio id="narration" autoplay src="tone.wav"></audio></body></html>`;

const AUDIO_CLEAN = AUDIO_BROKEN.replace("autoplay src", "autoplay controls src");

const LOCAL_RESOURCES = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Local resources</title>
<link rel="stylesheet" href="missing.css"><style>@font-face { font-family: Missing; src: url("missing.woff2"); } #background { background-image: url("missing-background.png"); }</style></head><body>
<h1>Local resources</h1><div id="background">Background</div><img src="missing.png" alt="Missing illustration"><audio src="missing.mp3" controls></audio><video src="missing.mp4" controls></video>
<a href="missing.pdf">Download guide</a><img src="tone.wav" alt="Existing local file"><img src="https://example.com/remote.png" alt="Remote image">
</body></html>`;

const AXE_INCOMPLETE_CONTRAST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Unresolved contrast</title>
<style>body { background: #faf9f5; color: #222; } .wrap { position: relative; } .overlap { position: absolute; inset: 0; pointer-events: none; }</style>
</head><body><main><h1>Contrast</h1><div class="wrap"><p id="target">Clearly dark text</p><div class="overlap"></div></div></main></body></html>`;

function toneWav(): Buffer {
	const sampleRate = 8000;
	const samples = sampleRate * 4;
	const wav = Buffer.alloc(44 + samples, 128);
	wav.write("RIFF", 0);
	wav.writeUInt32LE(36 + samples, 4);
	wav.write("WAVEfmt ", 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(sampleRate, 24);
	wav.writeUInt32LE(sampleRate, 28);
	wav.writeUInt16LE(1, 32);
	wav.writeUInt16LE(8, 34);
	wav.write("data", 36);
	wav.writeUInt32LE(samples, 40);
	for (let i = 0; i < samples; i++) wav[44 + i] = 128 + Math.round(32 * Math.sin(2 * Math.PI * 440 * i / sampleRate));
	return wav;
}

describe("automated checks fire on known defects", () => {
	let root: string;
	let server: StaticServer;
	let browser: Browser;

	before(async () => {
		root = await mkdtemp(join(tmpdir(), "praxity-check-checks-"));
		await writeFile(join(root, "broken.html"), BROKEN);
		await writeFile(join(root, "trap.html"), TRAP);
		await writeFile(join(root, "sibling.html"), SIBLING_INDICATOR);
		await writeFile(join(root, "links.html"), LINK_TEXT);
		await writeFile(join(root, "mouse-broken.html"), MOUSE_ONLY_BROKEN);
		await writeFile(join(root, "mouse-clean.html"), MOUSE_ONLY_CLEAN);
		await writeFile(join(root, "shortcut-broken.html"), SHORTCUT_BROKEN);
		await writeFile(join(root, "shortcut-clean.html"), SHORTCUT_CLEAN);
		await writeFile(join(root, "motion-broken.html"), MOTION_BROKEN);
		await writeFile(join(root, "motion-clean.html"), MOTION_CLEAN);
		await writeFile(join(root, "pointer-broken.html"), POINTER_BROKEN);
		await writeFile(join(root, "pointer-clean.html"), POINTER_CLEAN);
		await writeFile(join(root, "interaction-broken.html"), INTERACTION_BROKEN);
		await writeFile(join(root, "interaction-clean.html"), INTERACTION_CLEAN);
		await writeFile(join(root, "scope-partial.html"), SCOPE_PARTIAL);
		await writeFile(join(root, "scope-clean.html"), SCOPE_CLEAN);
		await writeFile(join(root, "scope-axe.html"), SCOPE_AXE);
		await writeFile(join(root, "spacing-clean.html"), SPACING_CLEAN);
		await writeFile(join(root, "text-scale-broken.html"), TEXT_SCALE_BROKEN);
		await writeFile(join(root, "dark-broken.html"), DARK_BROKEN);
		await writeFile(join(root, "settle-delayed.html"), SETTLE_DELAYED);
		await writeFile(join(root, "settle-stable.html"), SETTLE_STABLE);
		await writeFile(join(root, "settle-changing.html"), SETTLE_CHANGING);
		await writeFile(join(root, "low-component-contrast.html"), LOW_COMPONENT_CONTRAST);
		await writeFile(join(root, "low-graphic-contrast.html"), LOW_GRAPHIC_CONTRAST);
		await writeFile(join(root, "svg-line-contrast.html"), SVG_LINE_CONTRAST);
		await writeFile(join(root, "good-non-text-contrast.html"), GOOD_NON_TEXT_CONTRAST);
		await writeFile(join(root, "obscured.html"), OBSCURED);
		await writeFile(join(root, "partly-obscured.html"), PARTLY_OBSCURED);
		await writeFile(join(root, "state-broken.html"), STATE_CONTRAST_BROKEN);
		await writeFile(join(root, "state-clean.html"), STATE_CONTRAST_CLEAN);
		await writeFile(join(root, "state-browser-default.html"), STATE_CONTRAST_BROWSER_DEFAULT);
		await writeFile(join(root, "hidden-radio-ring.html"), HIDDEN_RADIO_RING);
		await writeFile(join(root, "hidden-radio-no-ring.html"), HIDDEN_RADIO_NO_RING);
		await writeFile(join(root, "scroll-broken.html"), SCROLL_BROKEN);
		await writeFile(join(root, "scroll-clean.html"), SCROLL_CLEAN);
		await writeFile(join(root, "scroll-reactive.html"), SCROLL_REACTIVE);
		await writeFile(join(root, "scroll-global-shortcut.html"), SCROLL_GLOBAL_SHORTCUT);
		await writeFile(join(root, "audio-broken.html"), AUDIO_BROKEN);
		await writeFile(join(root, "audio-clean.html"), AUDIO_CLEAN);
		await writeFile(join(root, "local-resources.html"), LOCAL_RESOURCES);
		await writeFile(join(root, "axe-incomplete-contrast.html"), AXE_INCOMPLETE_CONTRAST);
		await writeFile(join(root, "tone.wav"), toneWav());
		await writeFile(join(root, "controls-at-cap.html"), CONTROLS(60));
		await writeFile(join(root, "controls-over-cap.html"), CONTROLS(62));
		await writeFile(join(root, "hidden-first.html"), HIDDEN_FIRST);
		await writeFile(join(root, "repeated-blocks.html"), REPEATED_BLOCKS);
		await writeFile(join(root, "scope-frames.html"), SCOPE_FRAMES);
		await writeFile(join(root, "state-inert.html"), STATE_UNREACHED(`<button class="inert" disabled>Locked</button>`.repeat(60), ""));
		await writeFile(join(root, "state-gradient.html"), STATE_UNREACHED(`<button class="gradient">Shaded</button>`.repeat(60), ""));
		await writeFile(join(root, "state-mixed.html"), STATE_UNREACHED(`<button class="inert" disabled>Locked</button>`.repeat(57), `<button class="gradient">Shaded</button><a id="dim" href="#dim">Open practice set</a><button id="plain">Plain</button>`));
		server = await serve(root);
		browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
	});

	after(async () => {
		await browser?.close();
		await server?.close();
		await rm(root, { recursive: true, force: true });
	});

	const open = async (file: string): Promise<Page> => {
		const page = await browser.newPage();
		await page.goto(`${server.origin}/${file}`, { waitUntil: "load" });
		return page;
	};

	test("focusIndicators finds the control with no visible focus state", async () => {
		const page = await open("broken.html");
		const result = await focusIndicators(page, "broken.html");
		await page.close();

		assert.deepEqual(
			result.notes.filter((n) => n.includes("sampled 0")),
			[],
			"check sampled nothing — broken harness, not a clean page",
		);
		const hits = result.findings.filter((f) => f.rule === "focus-visible");
		assert.equal(hits.length, 1, `expected exactly the suppressed control, got ${hits.length}`);
		assert.ok(
			hits[0]?.selector?.includes("no-indicator"),
			`locator should identify the suppressed control, got: ${hits[0]?.selector}`,
		);
		assert.ok(!hits[0]?.selector?.includes("praxity-check-id"), "internal marker leaked into the locator");
	});

	test("keyboardWalk finds a focus trap", async () => {
		const page = await open("trap.html");
		const result = await keyboardWalk(page, "trap.html");
		await page.close();
		assert.ok(
			result.findings.some((f) => f.rule === "keyboard-trap"),
			"Tab was held on one element and no trap was reported",
		);
	});

	for (const type of ["date", "time", "datetime-local", "month", "week"]) {
		test(`keyboardWalk lets Tab leave a native ${type} input`, async () => {
			const page = await browser.newPage();
			const html = `<button>Before</button><input id="schedule" type="${type}" aria-label="Schedule"><button id="after" onfocus="document.title = 'After reached'">After</button>`;
			await page.setContent(html);
			const result = await keyboardWalk(page, "schedule.html");
			assert.deepEqual(result.findings, []);
			assert.deepEqual(result.notes, []);
			assert.equal(await page.title(), "After reached");
			await page.setContent(`${html}<script>document.getElementById("schedule").addEventListener("keydown", (event) => {
				if (event.key === "Tab") event.preventDefault();
			});</script>`);
			const blocked = await keyboardWalk(page, "blocked-schedule.html");
			assert.equal(blocked.findings.length, 1);
			assert.equal(blocked.findings[0]?.confidence, "high");
			assert.match(blocked.findings[0]?.evidence ?? "", /Focus stayed here for 13 Tab presses and 10 Shift\+Tab presses\./);
			await page.close();
		});
	}

	for (const tag of ["video", "audio"]) {
		test(`keyboardWalk lets Tab leave native ${tag} controls`, async () => {
			const page = await browser.newPage();
			await page.setContent(`<button>Before</button><${tag} controls src="${server.origin}/tone.wav"></${tag}><button onfocus="document.title = 'After reached'">After</button>`);
			const result = await keyboardWalk(page, "media.html");
			assert.deepEqual(result.findings, []);
			assert.equal(await page.title(), "After reached");
			await page.close();
		});
	}

	for (const handler of ["keydown", "blur"]) {
		test(`keyboardWalk confirms a JavaScript ${handler} trap in both directions`, async () => {
			const page = await browser.newPage();
			await page.setContent(`<button>Before</button><button id="trap">Trapped</button><button>After</button>
				<script>
				const trap = document.getElementById("trap");
				trap.addEventListener("${handler}", (event) => {
					if (event.type === "blur" || event.key === "Tab") { event.preventDefault(); trap.focus(); }
				});
				</script>`);
			const result = await keyboardWalk(page, "trapped.html");
			const traps = result.findings.filter((f) => f.rule === "keyboard-trap");
			assert.equal(traps.length, 1);
			assert.equal(traps[0]?.selector, "button#trap");
			assert.equal(traps[0]?.confidence, "high");
			assert.match(traps[0]?.evidence ?? "", /Focus stayed here for 13 Tab presses and 10 Shift\+Tab presses\./);
			assert.equal(traps[0]?.what, "Keyboard focus is trapped here. Neither Tab nor Shift+Tab moves it away.");
			await page.close();
		});
	}

	for (const reversePresses of [1, 4]) {
		test(`keyboardWalk lowers confidence when ${reversePresses} Shift+Tab presses escape`, async () => {
			const page = await browser.newPage();
			await page.setContent(`<button>Before</button><button id="trap">Forward blocked</button><button>After</button>
				<script>
				let backwards = 0;
				document.getElementById("trap").addEventListener("keydown", (event) => {
					if (event.key === "Tab" && (!event.shiftKey || ++backwards < ${reversePresses})) event.preventDefault();
				});
				</script>`);
			const result = await keyboardWalk(page, "forward-blocked.html");
			const traps = result.findings.filter((f) => f.rule === "keyboard-trap");
			assert.equal(traps.length, 1);
			assert.equal(traps[0]?.confidence, "medium");
			assert.equal(traps[0]?.what, "Tab cannot move past this control. Shift+Tab can, so this is not a full trap, but keyboard users cannot reach what comes after it.");
			assert.equal(traps[0]?.evidence, `accessible name "Forward blocked"; Focus stayed here for 13 Tab presses; Shift+Tab left after ${reversePresses} presses.`);
			assert.equal(traps[0]?.basis, "WCAG 2.1.1 Keyboard (A)");
			assert.equal(traps[0]?.fix, "Find the script that cancels Tab on this control and let Tab move to the next control.");
			await page.close();
		});
	}

	test("keyboardWalk restores its position after a native control and finds two following traps", async () => {
		const page = await browser.newPage();
		await page.setContent(`<input type="datetime-local" aria-label="Schedule"><button onfocus="document.title += 'between;'">Between</button>
			<button id="first">First trap</button><button id="second">Second trap</button><button>After</button>
			<script>
			for (const id of ["first", "second"]) document.getElementById(id).addEventListener("keydown", (event) => {
				if (event.key === "Tab") event.preventDefault();
			});
			</script>`);
		const result = await keyboardWalk(page, "two-traps.html");
		assert.deepEqual(result.findings.filter((f) => f.rule === "keyboard-trap").map((f) => [f.selector, f.confidence]), [
			["button#first", "high"], ["button#second", "high"],
		]);
		assert.match(await page.title(), /^between;between;/, "the walk must revisit the control reached by its forward probe");
		await page.close();
	});

	test("keyboardWalk preserves the five-trap limit", async () => {
		const page = await browser.newPage();
		await page.setContent(`${Array.from({ length: 6 }, (_, i) => `<button id="trap-${i}">Trap ${i}</button>`).join("")}
			<script>for (const button of document.querySelectorAll("button")) button.addEventListener("keydown", (event) => {
				if (event.key === "Tab") event.preventDefault();
			});</script>`);
		const result = await keyboardWalk(page, "many-traps.html");
		assert.equal(result.findings.filter((f) => f.rule === "keyboard-trap").length, 5);
		assert.deepEqual(result.notes, ["stopped the Tab key test on many-traps.html after 5 focus traps"]);
		await page.close();
	});

	for (const change of ["remove", "replace", "clone"]) {
		test(`keyboardWalk retains earlier traps when a later probe target undergoes ${change}`, async () => {
			const page = await browser.newPage();
			page.setDefaultTimeout(500);
			try {
				await page.setContent(`<button id="first">First trap</button><input id="schedule" type="datetime-local">
					<button id="after">After date</button><button id="last">Last trap</button><button onfocus="document.title = 'End reached'">End</button>
					<script>
					for (const id of ["first", "last"]) document.getElementById(id).onkeydown = (event) => {
						if (event.key === "Tab") event.preventDefault();
					};
					document.getElementById("after").onfocus = () => {
						const field = document.getElementById("schedule");
						if (!field) return;
						if ("${change}" === "remove") field.remove();
						else if ("${change}" === "replace") field.replaceWith(field.cloneNode());
						else if (!document.getElementById("copy")) { const copy = field.cloneNode(); copy.id = "copy"; field.after(copy); }
					};
					</script>`);
				const result = await keyboardWalk(page, "changing-target.html");
				assert.deepEqual(result.findings.filter((f) => f.rule === "keyboard-trap").map((f) => f.selector), ["button#first", "button#last"]);
				assert.equal(await page.title(), "End reached");
				if (change !== "clone") assert.ok(result.notes.some((note) => note.includes("could not confirm a keyboard trap at input#schedule")));
			} finally {
				await page.close();
			}
		});
	}

	test("keyboardWalk reconfirms a trap armed during restoration", async () => {
		const page = await browser.newPage();
		await page.setContent(`<button>Before</button><input id="schedule" type="datetime-local"><button id="after">After</button>
			<script>document.getElementById("after").onfocus = () => {
				document.getElementById("schedule").onkeydown = (event) => { if (event.key === "Tab") event.preventDefault(); };
			};</script>`);
		const result = await keyboardWalk(page, "armed-trap.html");
		assert.deepEqual(result.findings.map((f) => [f.selector, f.confidence]), [["input#schedule", "high"]]);
		await page.close();
	});

	test("keyboardWalk restores text and selection after probing a Tab-consuming textarea", async () => {
		const page = await browser.newPage();
		await page.setContent(`<button>Before</button><textarea id="editor"></textarea><button>After</button>
			<script>document.getElementById("editor").onkeydown = (event) => {
				if (event.key !== "Tab") return;
				event.preventDefault();
				event.target.setRangeText("\\t", event.target.selectionStart, event.target.selectionEnd, "end");
			};</script>`);
		const result = await keyboardWalk(page, "editor.html");
		assert.equal(result.findings[0]?.confidence, "high");
		assert.equal(await page.locator("#editor").inputValue(), "\t\t");
		assert.deepEqual(await page.locator("#editor").evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd]), [2, 2]);
		await page.close();
	});

	for (const slow of [false, true]) {
		test(`keyboardWalk bounds a ${slow ? "slow" : "large"} cycling page`, { timeout: 12_000 }, async (t) => {
			const page = await browser.newPage();
			t.signal.addEventListener("abort", () => { void page.close(); }, { once: true });
			try {
				await page.setContent(`${Array.from({ length: slow ? 500 : 2000 }, (_, i) => `<button id="b${i}">${i}</button>`).join("")}
					<script>
					let presses = 0;
					document.onkeydown = (event) => {
						if (event.key !== "Tab") return;
						document.body.dataset.presses = String(++presses);
						if (${slow}) { const end = performance.now() + 10; while (performance.now() < end) {} }
						if (document.activeElement === document.querySelector("button:last-of-type")) {
							event.preventDefault(); document.getElementById("b0").focus();
						}
					};
					</script>`);
				const started = performance.now();
				const result = await keyboardWalk(page, "cycle.html");
				assert.ok(performance.now() - started < 7_000, "keyboard walking must leave time for later checks");
				assert.ok(Number(await page.locator("body").getAttribute("data-presses")) <= 1000);
				assert.ok(result.notes.some((note) => note.includes("shared keyboard budget exhausted")));
			} finally {
				await page.close();
			}
		});
	}

	test("keyboardWalk shares its press budget across native-control confirmations", { timeout: 12_000 }, async (t) => {
		const page = await browser.newPage();
		t.signal.addEventListener("abort", () => { void page.close(); }, { once: true });
		try {
			await page.setContent(`${"<input type='datetime-local'>".repeat(100)}<button>After</button>
				<script>let presses = 0; document.onkeydown = (event) => {
					if (event.key === "Tab") document.body.dataset.presses = String(++presses);
				};</script>`);
			const result = await keyboardWalk(page, "many-native-controls.html");
			assert.deepEqual(result.findings, []);
			assert.ok(Number(await page.locator("body").getAttribute("data-presses")) <= 1000);
			assert.ok(result.notes.some((note) => note.includes("shared keyboard budget exhausted")));
		} finally {
			await page.close();
		}
	});

	test("nonTextContrast finds an author-styled low-contrast control boundary", async () => {
		const bad = await open("low-component-contrast.html");
		const badResult = await nonTextContrast(bad, "low-component-contrast.html");
		await bad.close();
		assert.ok(
			badResult.findings.some((f) => f.rule === "non-text-contrast-component"),
			"2.32:1 input boundary was not reported",
		);

		const good = await open("good-non-text-contrast.html");
		const goodResult = await nonTextContrast(good, "good-non-text-contrast.html");
		await good.close();
		assert.equal(goodResult.findings.length, 0, "conforming and browser-default controls were reported");
	});

	test("nonTextContrast finds a low-contrast required SVG part", async () => {
		const page = await open("low-graphic-contrast.html");
		const result = await nonTextContrast(page, "low-graphic-contrast.html");
		await page.close();
		assert.ok(
			result.findings.some((f) => f.rule === "non-text-contrast-graphic"),
			"2.32:1 meaning-bearing SVG stroke was not reported",
		);
	});

	test("nonTextContrast uses painted line strokes and the surface behind nearby marks", async () => {
		const page = await open("svg-line-contrast.html");
		const result = await nonTextContrast(page, "svg-line-contrast.html");
		await page.close();
		assert.deepEqual(
			result.findings.filter((f) => f.rule === "non-text-contrast-graphic").map((f) => f.selector),
			["circle#stroke-match", "circle#low-contrast"],
		);
	});

	test("stateContrast measures hover and focus text and indicator contrast", async () => {
		const bad = await open("state-broken.html");
		const badResult = await stateContrast(bad, "state-broken.html");
		await bad.close();
		for (const state of ["hover", "focus"]) {
			assert.ok(
				badResult.findings.some((f) => f.rule === "state-text-contrast" && f.evidence.includes(state)),
				`${state} text contrast was not reported`,
			);
		}
		assert.ok(
			badResult.findings.some((f) => f.rule === "state-non-text-contrast" && f.evidence.includes("focus")),
			"focus indicator contrast was not reported",
		);
		assert.ok(
			!badResult.findings.some((f) => f.rule === "state-non-text-contrast" && f.evidence.includes("hover")),
			"a merely subtle hover treatment was reported as required state information",
		);

		const good = await open("state-clean.html");
		const goodResult = await stateContrast(good, "state-clean.html");
		await good.close();
		assert.equal(goodResult.findings.length, 0, "conforming hover/focus colors were reported");

		const browserDefault = await open("state-browser-default.html");
		const browserDefaultResult = await stateContrast(browserDefault, "state-browser-default.html");
		await browserDefault.close();
		assert.equal(
			browserDefaultResult.findings.length,
			0,
			"the unmodified browser focus ring was reported as author-styled",
		);
	});

	test("stateContrast measures a hidden radio's enclosing label ring in dark mode", async () => {
		const page = await open("hidden-radio-ring.html");
		await page.emulateMedia({ colorScheme: "dark" });
		await page.locator("input").focus();
		const result = await stateContrast(page, "hidden-radio-ring.html");
		assert.deepEqual(result.findings, [], "the label's contrasting ring was missed");
		assert.deepEqual(result.needsReview, []);
		await page.close();
	});

	test("stateContrast reports a hidden radio without an adequate label focus change", async () => {
		const page = await open("hidden-radio-no-ring.html");
		await page.emulateMedia({ colorScheme: "dark" });
		for (const ring of ["none", "2px solid #161a21"]) {
			await page.addStyleTag({ content: `label:has(input:focus-visible) { outline: ${ring}; }` });
			const result = await stateContrast(page, "hidden-radio-no-ring.html");
			assert.deepEqual(result.findings.map((finding) => [finding.rule, finding.selector]), [["state-non-text-contrast", "input#chart"]]);
		}
		await page.addStyleTag({ content: `label, label:has(input:focus-visible) { outline: 2px solid #fafbfc; outline-offset: 2px; } input:focus-visible { outline: none; }` });
		const staticRing = await stateContrast(page, "hidden-radio-no-ring.html");
		assert.equal(staticRing.findings.filter((finding) => finding.rule === "state-non-text-contrast").length, 1);
		await page.setContent(`<style>div { opacity: 0; } input { opacity: 0; } label { display: inline-block; } label:has(input:focus-visible) { outline: 2px solid black; }</style><div><label><input type="radio">Chart</label></div>`);
		const invisibleRing = await stateContrast(page, "invisible-label.html");
		assert.equal(invisibleRing.findings.filter((finding) => finding.rule === "state-non-text-contrast").length, 1, "an ancestor hides the label ring");
		await page.close();
	});

	test("stateContrast shares sibling and associated-label sampling with focusIndicators", async () => {
		const page = await open("sibling.html");
		const result = await stateContrast(page, "sibling.html");
		assert.deepEqual(result.findings.map((finding) => finding.selector), ["input#dead"]);
		await page.setContent(`<style>input { opacity: 0; } label { display: inline-block; } body:has(input:focus-visible) label { outline: 2px solid black; }</style><div><input id="option" type="radio"></div><section><label for="option">Chart</label></section>`);
		assert.deepEqual((await stateContrast(page, "associated-label.html")).findings, []);
		assert.deepEqual((await focusIndicators(page, "associated-label.html")).findings, []);
		await page.setContent(`<style>input { opacity: 0; } span { display: inline-block; width: 0; height: 0; } span::before { content: ""; position: absolute; width: 30px; height: 30px; } input:focus-visible + span::before { outline: 2px solid black; }</style><input id="option" type="radio" aria-label="Chart"><span></span>`);
		assert.deepEqual((await stateContrast(page, "pseudo-ring.html")).findings, []);
		await page.close();
	});

	test("triage checks content pages with large forms and skips empty frame launchers", async () => {
		const page = await open("hidden-radio-ring.html");
		const frame = `<iframe title="Support form" srcdoc="<p>Form</p>" style="width:100vw;height:100vh"></iframe>`;
		await page.setContent(`<h1>Support</h1><p>Tell us what happened so we can help with your course.</p>${frame}`);
		assert.deepEqual(await triage(page, 200), { ok: true });
		await page.setContent(`<h1>Support</h1>${frame}`);
		assert.deepEqual(await triage(page, 200), { ok: true }, "ambiguous page should be checked");
		await page.setContent(frame);
		assert.equal((await triage(page, 200)).ok, false, "empty launcher should still be skipped");
		await page.close();
	});

	test("keyboardScrollableRegions proves a region responds to a keyboard key", async () => {
		const bad = await open("scroll-broken.html");
		const badResult = await keyboardScrollableRegions(bad, "scroll-broken.html");
		await bad.close();
		assert.equal(badResult.findings.filter((f) => f.rule === "scroll-region-keyboard").length, 1);

		const good = await open("scroll-clean.html");
		const goodResult = await keyboardScrollableRegions(good, "scroll-clean.html");
		await good.close();
		assert.equal(goodResult.findings.length, 0, "keyboard-scrollable region was reported");

		const reactive = await open("scroll-reactive.html");
		const reactiveResult = await keyboardScrollableRegions(reactive, "scroll-reactive.html");
		await reactive.close();
		assert.equal(reactiveResult.findings.length, 0, "reactive rerender discarded the scroll probe target");
	});

	test("keyboard scroll probes do not trigger page-level arrow shortcuts", async () => {
		const page = await open("scroll-global-shortcut.html");
		await keyboardScrollableRegions(page, "scroll-global-shortcut.html");
		assert.equal(new URL(page.url()).hash, "");
		await page.close();
	});

	test("selectors stay stable across Mantine's generated id prefixes", async () => {
		const page = await browser.newPage();
		const selector = async (id: string) => {
			await page.setContent(`<div data-block-id="accordion-1"><button id="${id}">Open</button></div>`);
			return page.locator("button").evaluate(
				(el, locate) => ((0, eval)(locate) as (node: Element) => string)(el),
				UNIQUE_SELECTOR,
			);
		};
		assert.equal(
			await selector("mantine-first-control-item-0"),
			await selector("mantine-second-control-item-0"),
		);
		await page.close();
	});

	test("audioAutoplay reports long autoplay without a sound control", async () => {
		const bad = await open("audio-broken.html");
		const badResult = await audioAutoplay(bad, "audio-broken.html");
		const playback = await bad.locator("audio").evaluate((audio: HTMLAudioElement) => ({
			paused: audio.paused, currentTime: audio.currentTime, duration: audio.duration,
			readyState: audio.readyState, error: audio.error?.message,
		}));
		await bad.close();
		assert.equal(badResult.findings.filter((f) => f.rule === "audio-autoplay").length, 1,
			JSON.stringify({ result: badResult, playback }));

		const good = await open("audio-clean.html");
		const goodResult = await audioAutoplay(good, "audio-clean.html");
		await good.close();
		assert.equal(goodResult.findings.length, 0, "native audio controls were ignored");
	});

	test("localResources reports missing same-origin package resources", async () => {
		const page = await open("local-resources.html");
		const result = await localResources(page, "local-resources.html");
		await page.close();

		assert.deepEqual(
			result.findings
				.map((finding) => finding.evidence.match(/missing(?:-background)?\.(?:css|mp3|mp4|pdf|png|woff2)/)?.[0])
				.sort(),
			["missing-background.png", "missing.css", "missing.mp3", "missing.mp4", "missing.pdf", "missing.png", "missing.woff2"],
		);
		assert.ok(result.findings.every((finding) => finding.evidence.includes("HTTP 404")));
		assert.equal(result.rules?.[0]?.kind, "contentQuality");
		assert.equal(result.rules?.[0]?.rulesetVersion, packageJson.version);
		assert.ok(result.evaluations?.some((evaluation) => evaluation.outcome === "failed"));
	});

	test("runAxe leaves symbol-only control contrast to the non-text check", async () => {
		const context = await browser.newContext();
		const page = await context.newPage();
		await page.goto(`${server.origin}/good-non-text-contrast.html`, { waitUntil: "load" });
		const result = await runAxe(page, "good-non-text-contrast.html");
		await context.close();
		assert.ok(
			!result.findings.some((finding) => finding.rule === "axe:color-contrast"),
			"symbol-only control was misreported as text contrast",
		);
		const imageAlt = result.rules?.find((rule) => rule.id === "axe:image-alt");
		assert.equal(imageAlt?.rulesetVersion, "4.12.1");
		assert.ok(imageAlt?.requirements.some((requirement) => requirement.criterion === "1.1.1"));
		assert.ok(imageAlt?.actRuleIds.includes("23a2a8"));
		assert.ok(result.rules?.find((rule) => rule.id === "axe:target-size")
			?.requirements.some((requirement) => requirement.criterion === "2.5.8"));
		assert.ok(result.evaluations?.some((evaluation) => evaluation.outcome === "passed"));
	});

	test("runAxe keeps incomplete contrast evidence out of findings", async () => {
		const context = await browser.newContext();
		const page = await context.newPage();
		await page.goto(`${server.origin}/axe-incomplete-contrast.html`, { waitUntil: "load" });
		const result = await runAxe(page, "axe-incomplete-contrast.html");
		await context.close();
		assert.ok(!result.findings.some((finding) => finding.rule === "axe:color-contrast"));
		assert.ok(result.needsReview?.some((item) =>
			item.rule === "axe:color-contrast" && item.selector?.includes("target") && item.evidence.includes("overlapped")),
		);
		assert.equal(result.needsReview?.find((item) => item.rule === "axe:color-contrast")?.what,
			"Check the contrast of this text by hand: it needs 4.5:1, or 3:1 for large text.");
		assert.ok(result.evaluations?.some((evaluation) =>
			evaluation.rule === "axe:color-contrast" && evaluation.outcome === "cantTell"
		));
	});

	test("runAxe asks plainly for a video caption review", async () => {
		const context = await browser.newContext();
		const page = await context.newPage();
		await page.goto(`${server.origin}/axe-incomplete-contrast.html`, { waitUntil: "load" });
		await page.setContent(`<html lang="en"><title>Video</title><main><h1>Video</h1><video src="${server.origin}/tone.wav" controls></video></main></html>`);
		const result = await runAxe(page, "video.html");
		assert.equal(result.needsReview?.find((item) => item.rule === "axe:video-caption")?.what, "Check that this video has captions.");
		await context.close();
	});

	test("focusNotObscured reports total fixed coverage but not partial overlap", async () => {
		const bad = await open("obscured.html");
		const badResult = await focusNotObscured(bad, "obscured.html");
		await bad.close();
		assert.ok(
			badResult.findings.some((f) => f.rule === "focus-not-obscured"),
			"control fully covered by a fixed header was not reported",
		);

		const good = await open("partly-obscured.html");
		const goodResult = await focusNotObscured(good, "partly-obscured.html");
		await good.close();
		assert.equal(goodResult.findings.length, 0, "partial overlap belongs to 2.4.12 AAA");
	});

	test("reflow finds content wider than 320px", async () => {
		const page = await open("broken.html");
		const result = await reflow(page, "broken.html");
		await page.close();
		const hit = result.findings.find((f) => f.rule === "reflow-320");
		assert.ok(hit, "900px container did not trigger a reflow finding");
		assert.equal(hit?.confidence, "high", "non-exempt text overflow is a conclusive failure");
	});

	test("textSpacing finds text clipped by a fixed-height container", async () => {
		const page = await open("broken.html");
		const result = await textSpacing(page, "broken.html");
		await page.close();
		assert.ok(
			result.findings.some((f) => f.rule === "text-spacing-clip"),
			"clipped text was not detected under WCAG spacing values",
		);
		assert.ok(
			result.findings.some((f) => f.selector === "div#clipped-x" && f.evidence.includes("horizontally")),
			"horizontally clipped nowrap text was not detected",
		);
		assert.ok(
			!result.findings.some((f) => f.selector === "div#scrollable-menu"),
			"reachable overflow:auto menu text was reported as clipped",
		);
		assert.ok(
			result.findings.some((f) => f.selector === "div#grown-clip"),
			"text in an overflow:auto region that grew past a clipping parent was not reported",
		);

		const clean = await open("spacing-clean.html");
		const cleanResult = await textSpacing(clean, "spacing-clean.html");
		await clean.close();
		assert.equal(cleanResult.findings.length, 0, "image overflow, text clipped before spacing, or text in a visible scroll region was reported as new text loss");
	});

	test("scopeCoverage records frame and shadow-root limits, but not empty subtrees", async () => {
		const context = await browser.newContext();
		await instrumentShadowRoots(context);
		const partial = await context.newPage();
		await partial.goto(`${server.origin}/scope-partial.html`, { waitUntil: "load" });
		const partialResult = await scopeCoverage(partial, "scope-partial.html");
		await context.close();
		assert.equal(partialResult.findings.length, 0, "scope limits must be notes, not defects");
		const checks = new Set(partialResult.untested?.map((evaluation) => evaluation.check));
		assert.ok(checks.has("native-checks:same-origin-frame"));
		assert.ok(checks.has("native-checks:open-shadow-root"));
		assert.ok(checks.has("page-scope:closed-shadow-root"));
		assert.match(
			partialResult.untested?.find((evaluation) => evaluation.check === "page-scope:unavailable-frame")?.reason ?? "",
			/provider "inline", title "Sandboxed exercise", URL "srcdoc"/,
		);
		assert.ok(partialResult.notes.some((note) => note.includes('embedded frame "Sandboxed exercise" could not be checked')));
		assert.ok(!partialResult.notes.join(" ").includes("DOM scope"));

		const clean = await open("scope-clean.html");
		const cleanResult = await scopeCoverage(clean, "scope-clean.html");
		await clean.close();
		assert.deepEqual(cleanResult.notes, [], "control-free frame and shadow subtrees made a clean result partial");
	});

	test("runAxe enters same-origin frames and open shadow roots", async () => {
		const context = await browser.newContext();
		await instrumentShadowRoots(context);
		const page = await context.newPage();
		await page.goto(`${server.origin}/scope-axe.html`, { waitUntil: "load" });
		const result = await runAxe(page, "scope-axe.html");
		await context.close();
		assert.equal(
			result.findings.filter((finding) => finding.rule === "axe:button-name").length,
			2,
			"axe did not report both nested unnamed buttons",
		);
	});

	for (const [label, rule, prefix, cleanReason] of [
		["finds a click-only div but not a native button or static chart", "mouse-only-control", "mouse", "native button or static chart was reported as mouse-only"],
		["finds a bare document key but not Ctrl+key", "character-key-shortcut", "shortcut", "modified shortcut was reported as character-only"],
		["finds down-event completion but not click activation", "pointer-down-activation", "pointer", "up-event click activation was reported"],
	] as const) {
		test(`interactionChecks ${label}`, async () => {
			const broken = await open(`${prefix}-broken.html`);
			const brokenResult = await interactionChecks(broken, `${prefix}-broken.html`);
			await broken.close();
			assert.equal(brokenResult.findings.filter((f) => f.rule === rule).length, 1);

			const clean = await open(`${prefix}-clean.html`);
			const cleanResult = await interactionChecks(clean, `${prefix}-clean.html`);
			await clean.close();
			assert.equal(cleanResult.findings.length, 0, cleanReason);
		});
	}

	test("interactionChecks feeds all three analyses from one snapshot", async () => {
		const broken = await open("interaction-broken.html");
		const brokenResult = await interactionChecks(broken, "interaction-broken.html");
		const rules = new Set(brokenResult.findings.map((finding) => finding.rule));
		assert.deepEqual(rules, new Set(["mouse-only-control", "character-key-shortcut", "pointer-down-activation"]));
		const mouse = brokenResult.findings.find((finding) => finding.rule === "mouse-only-control");
		assert.ok(mouse?.selector, "mouse-only finding has no selector");
		assert.equal(await broken.locator(mouse.selector).count(), 1, `selector is not unique: ${mouse.selector}`);
		assert.ok(!mouse.selector.includes("Open lesson"), "accessible name leaked into the CSS selector");
		assert.ok(mouse.evidence.includes("Open lesson"), "accessible name was not moved to evidence");
		await broken.close();

		const clean = await open("interaction-clean.html");
		const cleanResult = await interactionChecks(clean, "interaction-clean.html");
		await clean.close();
		assert.equal(cleanResult.findings.length, 0, "conforming listener patterns were reported");
	});

	test("pauseStopHide finds automatic motion and honors controls and preload exceptions", async () => {
		const broken = await open("motion-broken.html");
		await broken.waitForTimeout(50);
		const brokenResult = await pauseStopHide(broken, "motion-broken.html");
		await broken.close();
		for (const id of ["animation", "transition", "marquee", "carousel"]) {
			assert.ok(brokenResult.findings.some((f) => f.selector === `div#${id}` || f.selector === `marquee#${id}`), `${id} motion was not reported`);
		}
		assert.ok(!brokenResult.findings.some((f) => f.selector === "div#preloader"), "essential preload progress was reported");

		const clean = await open("motion-clean.html");
		const cleanResult = await pauseStopHide(clean, "motion-clean.html");
		await clean.close();
		assert.equal(cleanResult.findings.length, 0, "motion with a working pause control was reported");
	});

	test("textScale finds newly clipped text and restores the page", async () => {
		const page = await open("text-scale-broken.html");
		const originalViewport = page.viewportSize();
		const originalSize = await page.locator("#scale-clip").evaluate((element) => getComputedStyle(element).fontSize);
		const result = await textScale(page, "text-scale-broken.html");

		assert.ok(result.findings.some((finding) =>
			finding.rule === "text-scale-clip" && finding.selector?.includes("scale-clip")));
		assert.equal(await page.locator("#scale-clip").evaluate((element) => getComputedStyle(element).fontSize), originalSize);
		assert.deepEqual(page.viewportSize(), originalViewport);
		await page.close();
	});

	test("darkSchemeVisuals finds dark-only contrast and restores light preference", async () => {
		const context = await browser.newContext();
		const page = await context.newPage();
		await page.goto(`${server.origin}/dark-broken.html`, { waitUntil: "load" });
		const result = await darkSchemeVisuals(page, "dark-broken.html");

		assert.ok(result.findings.some((finding) =>
			finding.rule === "axe:color-contrast" && finding.evidence.startsWith("dark colour scheme;")));
		assert.equal(await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches), false);
		await context.close();
	});

	test("settle waits through delayed hydration and notes a deadline", async () => {
		const delayed = await open("settle-delayed.html");
		const delayedNote = await settle(delayed, 4000);
		assert.equal(delayedNote, undefined, "delayed page did not reach a stable rendered state");
		assert.equal(await delayed.locator("button").count(), 1, "settle returned on the stable Loading shell");
		await delayed.close();

		const stable = await open("settle-stable.html");
		const stableNote = await settle(stable, 3000);
		await stable.close();
		assert.equal(stableNote, undefined, "an already-stable page produced a partial-result note");

		const changing = await open("settle-changing.html");
		const changingNote = await settle(changing, 600);
		await changing.close();
		assert.ok(changingNote?.includes("still changing") && changingNote.includes("incomplete"), "deadline did not produce a partial-result note");
	});

	test("altTextQuality separates template variables from filenames", async () => {
		const page = await open("broken.html");
		const result = await altTextQuality(page, "broken.html");
		await page.close();
		const rules = result.findings.map((f) => f.rule).sort();
		assert.deepEqual(rules, ["alt-filename", "alt-template-variable"]);
	});
	test("linkTextQuality flags known-useless text and ambiguous repeats, not good links", async () => {
		const page = await open("links.html");
		const result = await linkTextQuality(page, "links.html");
		await page.close();

		const useless = result.findings.filter((f) => f.rule === "link-text-uninformative");
		assert.equal(useless.length, 2, `expected both "click here" links, got ${useless.length}`);

		const ambiguous = result.findings.filter((f) => f.rule === "link-text-ambiguous");
		assert.equal(ambiguous.length, 1, "two 'Apply' links to different targets should be one finding");

		const flagged = JSON.stringify(result.findings);
		assert.ok(!flagged.includes("Book a campus tour"), "descriptive link text was flagged");
		assert.ok(!flagged.includes("prospectus"), "aria-label supplying purpose was flagged");
	});

	test("focusIndicators accepts a ring drawn on a sibling, and still catches none at all", async () => {
		const page = await open("sibling.html");
		const result = await focusIndicators(page, "sibling.html");
		await page.close();

		const flagged = result.findings.map((f) => f.selector ?? "").join(" ");
		assert.ok(!flagged.includes("#opt"), `sibling-drawn ring was reported as missing: ${flagged}`);
		assert.ok(flagged.includes("#dead"), `a control with no indicator anywhere was missed: ${flagged}`);
	});

	test("control-limited checks record the controls they skipped, only when the page exceeds the limit", async () => {
		const checks = { focusIndicators, stateContrast, focusNotObscured };
		for (const [name, check] of Object.entries(checks)) {
			const atCap = await open("controls-at-cap.html");
			const atCapResult = await check(atCap, "controls-at-cap.html");
			await atCap.close();
			assert.deepEqual(atCapResult.partial ?? [], [], `${name} reported skipped controls at the limit`);

			const overCap = await open("controls-over-cap.html");
			const overCapResult = await check(overCap, "controls-over-cap.html");
			await overCap.close();
			assert.equal(overCapResult.untested, undefined, `${name} partial coverage was reported as a check that did not run`);
			assert.equal(overCapResult.findings.length, 0, `${name} reported skipped controls as defects`);
			assert.deepEqual(overCapResult.partial?.map(({ reason, ...entry }) => entry), [{
				check: name, page: "controls-over-cap.html", state: "initial", colorScheme: "light", selected: 60, measured: 60, total: 62, skipped: ["button#b60", "button#b61"],
			}]);
			assert.match(overCapResult.partial?.[0]?.reason ?? "", /selects at most 60 controls per page and state, and measured 60 of them\. The other 2 of 62 controls were not tested\./);
		}

		const dark = await open("controls-over-cap.html");
		const darkResult = await darkSchemeVisuals(dark, "controls-over-cap.html");
		await dark.close();
		assert.deepEqual(darkResult.partial?.map((entry) => [entry.check, entry.state, entry.colorScheme, entry.skipped.length]).sort(), [["focusIndicators", "dark", "dark", 2], ["stateContrast", "dark", "dark", 2]]);
		assert.ok(darkResult.partial?.every((entry) => entry.reason.startsWith("Dark colour scheme: ")));
	});

	test("control-limited checks that measure none of the selected controls keep the skipped controls and report the check as not run", async () => {
		for (const [name, check] of Object.entries({ focusIndicators, stateContrast, focusNotObscured })) {
			const page = await open("hidden-first.html");
			const result = await check(page, "hidden-first.html");
			await page.close();
			assert.deepEqual(result.partial?.map((entry) => [entry.selected, entry.measured, entry.total, entry.skipped]), [[60, 0, 61, ["button#next"]]], name);
			assert.deepEqual(result.untested?.map((entry) => [entry.check, entry.reason]), [[name, `${name} measured none of the 60 selected controls on hidden-first.html`]]);
			assert.ok(!result.notes.some((note) => /^Tested .* on \d+ of/.test(note)), `${name} claimed tested controls: ${result.notes.join(" | ")}`);
			assert.deepEqual(result.findings, []);
		}
		const clean = await open("controls-at-cap.html");
		const cleanResult = await focusNotObscured(clean, "controls-at-cap.html");
		await clean.close();
		assert.deepEqual([cleanResult.findings, cleanResult.untested, cleanResult.partial, cleanResult.notes], [[], undefined, undefined, []], "measured controls with no defect are neither untested nor partial");
	});

	test("stateContrast counts a control as measured only when hover or focus reached it and could be evaluated", async () => {
		const run = async (file: string) => {
			const page = await open(file);
			const result = await stateContrast(page, file);
			await page.close();
			return result;
		};
		for (const file of ["state-inert.html", "state-gradient.html"]) {
			const result = await run(file);
			assert.deepEqual(result.partial?.map((entry) => [entry.selected, entry.measured, entry.skipped]), [[60, 0, ["button#next"]]], file);
			assert.deepEqual(result.untested?.map((entry) => entry.reason), [`stateContrast measured none of the 60 selected controls on ${file}`], file);
		}
		assert.equal((await run("state-inert.html")).needsReview?.length, 0, "unreached states produced review items");
		assert.equal((await run("state-gradient.html")).needsReview?.filter((item) => item.rule === "state-contrast-compositing").length, 120, "manual review items for every reached state must remain");

		const mixed = await run("state-mixed.html");
		assert.equal(mixed.untested, undefined);
		assert.deepEqual(mixed.partial?.map((entry) => [entry.selected, entry.measured, entry.total]), [[60, 2, 61]]);
		assert.deepEqual(mixed.findings.filter((finding) => finding.rule === "state-text-contrast").map((finding) => [finding.selector, finding.evidence.split(";")[0]]).sort(), [["a#dim", "focus"], ["a#dim", "hover"]]);
		assert.deepEqual(mixed.needsReview?.map((item) => item.evidence.split(";")[0]).sort(), ["focus", "hover"]);
	});

	test("skipped controls inside repeated block ids keep unique selectors", async () => {
		const page = await open("repeated-blocks.html");
		const result = await focusIndicators(page, "repeated-blocks.html");
		const skipped = result.partial?.[0]?.skipped ?? [];
		const resolved = await page.evaluate((selectors) => selectors.map((selector) => {
			const matches = document.querySelectorAll(selector);
			return matches.length === 1 ? matches[0]!.textContent : `${matches.length} matches`;
		}), skipped);
		await page.close();
		assert.deepEqual(resolved, ["First answer", "Second answer"], `selectors: ${JSON.stringify(skipped)}`);
	});

	test("scopeCoverage finds controls in nested frames and describes malformed and data frame sources without their contents", async () => {
		const page = await open("scope-frames.html");
		const result = await scopeCoverage(page, "scope-frames.html");
		await page.close();
		assert.match(result.untested?.find((entry) => entry.check === "native-checks:same-origin-frame")?.reason ?? "", /^1 of 2 same-origin frames contain controls/);
		const unavailable = result.untested?.find((entry) => entry.check === "page-scope:unavailable-frame")?.reason ?? "";
		assert.match(unavailable, /provider "invalid", title "Broken", URL "invalid URL"/);
		assert.match(unavailable, /provider "data", title "Inline data", URL "data:"/);
		assert.ok(unavailable.length < 1_000, `reason has ${unavailable.length} characters`);
		const many = describeUnavailableFrames(Array.from({ length: 25 }, (_, i) => ({ provider: "example.com", title: `Frame ${i}`, url: "/embed" })));
		assert.match(many, /^25 frames were unavailable[\s\S]*Frame 19"[^;]*; and 5 more$/);
		assert.doesNotMatch(many, /Frame 20/);
	});
});
