import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { instrumentShadowRoots } from "../src/checks.ts";
import { discover } from "../src/discover.ts";
import { htmlFeedback } from "../src/feedback.ts";
import { importHtmlReview, readHtmlReviewBundle, writeHtmlReviewBundle, type HtmlReview } from "../src/html-review.ts";
import { createReport } from "../src/report.ts";
import { serve } from "../src/serve.ts";
import { prepareInteractionReview } from "../src/interaction-review.ts";

test("interaction-review evidence preserves behaviour differences in identical tab markup", async () => {
	const root = fileURLToPath(new URL("../bench/interaction-review/tabs", import.meta.url));
	const server = await serve(root);
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ serviceWorkers: "block" });
		const pages = (await discover(root, server.origin)).pages;
		const packet = await prepareInteractionReview(context, pages, [], "tabs");

		assert.match(packet.markdown, /Components prepared for review: 3/);
		assert.match(packet.markdown, /Sending this file to an LLM or another service shares the included course content/);
		const clean = packet.markdown.split("First location: `clean.html`")[1]?.split("#### Candidate")[0] ?? "";
		const defect = packet.markdown.split("First location: `defect.html`")[1]?.split("### Dialogs")[0] ?? "";
		const manual = packet.markdown.split("First location: `manual-clean.html`")[1]?.split("### Dialogs")[0] ?? "";
		assert.match(clean, /Action: `ArrowRight`[\s\S]*?After: `\{"active":"button#tab-two"/);
		assert.match(defect, /Action: `ArrowRight`[\s\S]*?After: `\{"active":"button#tab-one"/);
		assert.match(manual, /Action: `ArrowRight`[\s\S]*?"tabindex":"-1","aria-selected":"false"/);
		assert.match(manual, /Action: `Enter`[\s\S]*?"tabindex":"0","aria-selected":"true"/);

		const choicesRoot = fileURLToPath(new URL("../bench/interaction-review/choices", import.meta.url));
		const choicesServer = await serve(choicesRoot);
		try {
			const choices = await prepareInteractionReview(
				await browser.newContext({ serviceWorkers: "block" }),
				(await discover(choicesRoot, choicesServer.origin)).pages,
				[],
				"choices",
			);
			assert.match(choices.markdown, /No interaction was prepared/);
			assert.match(choices.markdown, /Native select popup and keyboard state are not observable reliably in headless Chromium/);
			} finally {
				await choicesServer.close();
			}

			const stateRoot = fileURLToPath(new URL("../bench/interaction-review/state-context", import.meta.url));
			const stateServer = await serve(stateRoot);
			const stateContext = await browser.newContext({
				serviceWorkers: "block",
				viewport: { width: 1280, height: 720 },
				colorScheme: "light",
			});
			try {
				const state = await prepareInteractionReview(
					stateContext,
					(await discover(stateRoot, stateServer.origin)).pages,
					[],
					"state-context",
				);
				assert.match(state.markdown, /Browser: Playwright chromium/);
				assert.match(state.markdown, /Viewport: 1280 × 720 CSS px/);
				assert.match(state.markdown, /Theme: lesson-light; preferred colour scheme: light/);
				assert.match(state.markdown, /Semantic context: `h3`[\s\S]*Rendered HTML context:[\s\S]*<h3><button id="section"/);
				const stateful = state.markdown.split("### Carousels, sortable tables, toggles, checkboxes, and sliders")[1]?.split("### Live regions and loading")[0] ?? "";
				const checkbox = stateful.split("First location: `page.html` — `span#custom-check`")[1]?.split("#### Candidate")[0] ?? "";
				const slider = stateful.split("First location: `page.html` — `span#speed`")[1]?.split("#### Candidate")[0] ?? "";
				assert.match(checkbox, /Action: `Space`[\s\S]*?After: `[^`]*"aria-checked":"true"/);
				assert.match(slider, /Action: `ArrowRight`[\s\S]*?After: `[^`]*"aria-valuenow":"2"/);
				assert.match(slider, /Action: `ArrowLeft \(restore\)`[\s\S]*?After: `[^`]*"aria-valuenow":"1"/);
				const live = state.markdown.split("### Live regions and loading")[1]?.split("### Interaction flows")[0] ?? "";
				assert.doesNotMatch(live, /Reading guide disabled/, "restoration message leaked into a later candidate");
				const flows = state.markdown.split("### Interaction flows")[1] ?? "";
				assert.match(state.markdown, /43-rule checklist/);
				assert.match(flows, /Action: `hover`[\s\S]*?After: `[^`]*span#tip[^`]*"visible":true/);
				assert.match(flows, /Action: `hover described tooltip`[\s\S]*?After: `[^`]*span#tip[^`]*"visible":true/);
				assert.match(flows, /Action: `Escape`[\s\S]*?After: `[^`]*span#tip[^`]*"visible":false/);
			} finally {
				await stateContext.close();
				await stateServer.close();
			}
			const reorderRoot = fileURLToPath(new URL("../bench/interaction-review/reorder", import.meta.url));
			const reorderServer = await serve(reorderRoot);
			try {
				const reorder = await prepareInteractionReview(
					await browser.newContext({ serviceWorkers: "block" }),
					(await discover(reorderRoot, reorderServer.origin)).pages,
					[],
					"reorder",
				);
				const flows = reorder.markdown.split("### Interaction flows")[1] ?? "";
				assert.match(flows, /Action: `Space \(lift\)`/);
				assert.match(flows, /Action: `Alt\+ArrowDown`[\s\S]*?After: `[^`]*Key Concepts moved below Summary, now position 3 of 3/);
			} finally {
				await reorderServer.close();
			}
		} finally {
		await browser.close();
		await server.close();
	}
});

const LIMITED = `<!doctype html><html lang="en"><head><title>Limited review</title></head><body>
<h1>Limited review</h1><p>This lesson has a help dialog, embedded exercises and custom components.</p>
<dialog id="help" aria-label="Help"><button>Close</button></dialog>
<iframe title="Embedded tabs" srcdoc="<div role='tablist'><button role='tab' aria-selected='true'>One</button><button role='tab'>Two</button></div>"></iframe>
<iframe title="Sandboxed quiz" sandbox srcdoc="<button>Quiz</button>"></iframe>
<div id="open-host"></div><div id="closed-host"></div>
<script>
document.getElementById("open-host").attachShadow({ mode: "open" }).innerHTML = '<button aria-expanded="false">More</button>';
document.getElementById("closed-host").attachShadow({ mode: "closed" }).innerHTML = '<button aria-expanded="false">Hidden</button>';
</script></body></html>`;

test("interaction-review evidence records unprepared frames, shadow roots and untested interactions as gaps, not defects", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "check-review-gaps-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const source = join(dir, "source"), bundle = join(dir, "bundle");
	await mkdir(source);
	await writeFile(join(source, "index.html"), LIMITED);
	const server = await serve(source);
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ serviceWorkers: "block" });
		await instrumentShadowRoots(context);
		const discovery = await discover(source, server.origin);
		const packet = await prepareInteractionReview(context, discovery.pages, [], "limited");
		const gaps = packet.evidence.gaps;
		assert.deepEqual(gaps.map((gap) => gap.kind).sort(), ["closed-shadow-root", "interaction", "open-shadow-root", "same-origin-frame", "unavailable-frame"]);
		assert.ok(gaps.every((gap) => gap.page === "index.html"));
		assert.deepEqual(gaps.find((gap) => gap.kind === "interaction"), {
			page: "index.html", kind: "interaction", surface: "dialogs", selector: "dialog#help",
			reason: "Dialog was not visible and no trigger was inferred; open/close behaviour remains unexercised.",
		});
		assert.match(gaps.find((gap) => gap.kind === "unavailable-frame")?.reason ?? "", /title "Sandboxed quiz"/);
		assert.match(packet.markdown, /Embedded frames and shadow roots not prepared, grouped by page and kind:\n(?: {2}- `index\.html`: .+\n){4}- Components/);
		assert.match(packet.markdown, /Components with interactions not tested: 1\. Each component's interaction note says what was not tested\.\n {2}- `index\.html` — `dialog#help` \(Dialogs\)/);

		const contentSha256 = "c".repeat(64);
		await writeHtmlReviewBundle(bundle, source, contentSha256, packet, false);
		const reviewPath = join(bundle, "review.json");
		const { manifest, evidence } = await readHtmlReviewBundle(reviewPath, contentSha256, discovery);
		const review: HtmlReview = {
			schemaVersion: "html-review-2", contentSha256, evidenceSha256: manifest.evidenceSha256, tier: "inference", checks: ["accessibility"],
			pagesReviewed: ["index.html"], candidatesReviewed: evidence.candidates.map((candidate) => candidate.id), reviewer: { model: "synthetic" }, findings: [],
		};
		await writeFile(reviewPath, JSON.stringify(review));
		const report = createReport("limited", false, discovery, [], [], false, { runtime: { name: "node", version: "test" }, browser: null, viewport: null, colorScheme: null }, []);
		report.inferenceReviews = [await importHtmlReview(reviewPath, contentSha256, discovery)];
		const coverage = htmlFeedback(report).coverage.filter((entry) => entry.method === "inference");
		assert.equal(coverage[0]?.status, "partial");
		assert.match(coverage[0]?.reason ?? "", /Known gaps in the retained evidence are listed as 5 untested coverage entries/);
		assert.equal(coverage.filter((entry) => entry.outcome === "untested").length, 5);
		assert.deepEqual(coverage.find((entry) => entry.location?.format === "html" && entry.location.selector === "dialog#help")?.location,
			{ format: "html", contentSha256, page: "index.html", selector: "dialog#help" });
		assert.ok(!JSON.stringify(htmlFeedback(report)).includes('"complete"'));
		assert.deepEqual(htmlFeedback(report).findings, []);
	} finally {
		await browser.close();
		await server.close();
	}
});

const UNFOCUSABLE = `<!doctype html><html lang="en"><head><title>Unfocusable widgets</title></head><body>
<h1>Unfocusable widgets</h1><p>These widgets cannot take keyboard focus in this state.</p>
<div hidden><div role="tablist" id="hidden-tabs"><button role="tab" aria-selected="true">One</button><button role="tab">Two</button></div></div>
<button id="mute" aria-pressed="false" disabled>Mute</button>
<iframe title="Outer" srcdoc="<iframe title='Inner' srcdoc='<div role=&quot;tablist&quot;><button role=&quot;tab&quot;>A</button></div>'></iframe>"></iframe>
<iframe title="Broken" sandbox src="https://"></iframe>
<iframe title="Inline data" src="data:text/html,${"x".repeat(100_050)}"></iframe>
</body></html>`;

test("interaction-review sends no keys to a control that focus cannot reach and records the setup failure as a gap", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "check-review-focus-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const source = join(dir, "source"), bundle = join(dir, "bundle");
	await mkdir(source);
	await writeFile(join(source, "index.html"), UNFOCUSABLE);
	const server = await serve(source);
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ serviceWorkers: "block" });
		await instrumentShadowRoots(context);
		const discovery = await discover(source, server.origin);
		const packet = await prepareInteractionReview(context, discovery.pages, [], "unfocusable");
		const candidates = packet.evidence.candidates;
		for (const selector of ["div#hidden-tabs", "button#mute"]) {
			const candidate = candidates.find((item) => item.selector === selector);
			assert.deepEqual(candidate?.traces, [], `${selector} recorded actions sent to another element`);
			const gap = packet.evidence.gaps.find((item) => item.kind === "interaction" && item.selector === selector);
			assert.match(gap?.reason ?? "", /^Focus did not move to the (selected or first tab|toggle), so no key was sent\.$/, selector);
		}
		assert.match(packet.evidence.gaps.find((gap) => gap.kind === "same-origin-frame")?.reason ?? "", /^1 of 2 same-origin frames/);
		const frames = packet.evidence.gaps.find((gap) => gap.kind === "unavailable-frame")?.reason ?? "";
		assert.match(frames, /provider "invalid", title "Broken", URL "invalid URL"/);
		assert.match(frames, /provider "data", title "Inline data", URL "data:"/);
		assert.ok(!frames.includes("xxxx"), "frame data was copied into the gap reason");

		const contentSha256 = "d".repeat(64);
		await writeHtmlReviewBundle(bundle, source, contentSha256, packet, false);
		const reviewPath = join(bundle, "review.json");
		const { manifest, evidence } = await readHtmlReviewBundle(reviewPath, contentSha256, discovery);
		await writeFile(reviewPath, JSON.stringify({
			schemaVersion: "html-review-2", contentSha256, evidenceSha256: manifest.evidenceSha256, tier: "inference", checks: ["accessibility"],
			pagesReviewed: ["index.html"], candidatesReviewed: evidence.candidates.map((candidate) => candidate.id), reviewer: { model: "synthetic" }, findings: [],
		} satisfies HtmlReview));
		const report = createReport("unfocusable", false, discovery, [], [], false, { runtime: { name: "node", version: "test" }, browser: null, viewport: null, colorScheme: null }, []);
		report.inferenceReviews = [await importHtmlReview(reviewPath, contentSha256, discovery)];
		assert.equal(htmlFeedback(report).coverage.find((entry) => entry.method === "inference")?.status, "partial");
	} finally {
		await browser.close();
		await server.close();
	}
});
