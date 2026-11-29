import assert from "node:assert/strict";
import fs from "node:fs";
import esbuild from "esbuild";

// Bundle pure TypeScript modules in memory (mocking "obsidian" for find.ts).
const bundle = await esbuild.build({
	stdin: {
		contents: `
			export { BUILTIN_SPECS, BUILTIN_KEYS, normalizeKeyEvent, tokenizeSequence, KeyChordEngine } from "./src/keys.ts";
			export { generateHintStrings } from "./src/hints/labels.ts";
			export { parseFindQuery } from "./src/find.ts";
			export { initWebviewVimium } from "./src/webview-inject.ts";
		`,
		resolveDir: process.cwd(),
		loader: "ts",
	},
	bundle: true,
	write: false,
	format: "esm",
	target: "es2018",
	plugins: [
		{
			name: "stub-obsidian",
			setup(build) {
				build.onResolve({ filter: /^obsidian$/ }, () => ({
					path: "obsidian",
					namespace: "stub",
				}));
				build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
					contents: "export class Notice {} export class Modal {}",
					loader: "js",
				}));
			},
		},
	],
});

const mod = await import(
	`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
);

// 1. Hint labels: prefix-free, exact length, deduplicated.
{
	const labels = mod.generateHintStrings(25, "ssadfjklew");
	assert.equal(labels.length, 25);
	assert.equal(new Set(labels).size, 25);
	for (let i = 0; i < labels.length; i++) {
		for (let j = 0; j < labels.length; j++) {
			if (i !== j) {
				assert.equal(
					labels[j].startsWith(labels[i]),
					false,
					`label ${labels[i]} is a prefix of ${labels[j]}`
				);
			}
		}
	}
}

// 2. Key normalization (including macOS Alt+letter via KeyboardEvent.code).
{
	const mk = (overrides) => ({
		key: "",
		code: "",
		altKey: false,
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		...overrides,
	});
	assert.equal(mod.normalizeKeyEvent(mk({ key: "Shift" }), false), null);
	assert.equal(mod.normalizeKeyEvent(mk({ key: "j" }), false), "j");
	assert.equal(
		mod.normalizeKeyEvent(mk({ key: "G", shiftKey: true }), false),
		"G"
	);
	assert.equal(
		mod.normalizeKeyEvent(mk({ key: "f", altKey: true }), false),
		"<a-f>"
	);
	assert.equal(
		mod.normalizeKeyEvent(
			mk({ key: "ƒ", code: "KeyF", altKey: true }),
			true
		),
		"<a-f>"
	);
	assert.equal(
		mod.normalizeKeyEvent(mk({ key: "[", ctrlKey: true }), false),
		"<c-[>"
	);
}

// 3. Sequence tokenizer.
{
	assert.deepEqual(mod.tokenizeSequence("gg"), ["g", "g"]);
	assert.deepEqual(mod.tokenizeSequence("yf"), ["y", "f"]);
	assert.deepEqual(mod.tokenizeSequence("gx"), ["g", "x"]);
	assert.deepEqual(mod.tokenizeSequence("<<"), ["<", "<"]);
	assert.deepEqual(mod.tokenizeSequence(">>"), [">", ">"]);
	assert.deepEqual(mod.tokenizeSequence("<a-f>"), ["<a-f>"]);
	assert.deepEqual(mod.tokenizeSequence("<C-a>b"), ["<c-a>", "b"]);
	assert.deepEqual(mod.tokenizeSequence("ArrowDown"), ["ArrowDown"]);
}

// 4. KeyChordEngine counts, 0 vs 10j, chords, dead-end recovery.
{
	globalThis.window = { setTimeout, clearTimeout };
	const calls = [];
	const engine = new mod.KeyChordEngine(() => [
		{ tokens: ["j"], run: (c) => calls.push(["j", c]) },
		{ tokens: ["0"], run: (c) => calls.push(["0", c]) },
		{ tokens: ["y", "f"], run: (c) => calls.push(["yf", c]) },
		{ tokens: ["g", "g"], run: (c) => calls.push(["gg", c]) },
		{ tokens: ["g", "x"], run: (c) => calls.push(["gx", c]) },
	]);
	assert.equal(engine.feed("5"), true);
	assert.equal(engine.feed("j"), true);
	assert.equal(engine.feed("0"), true);
	assert.equal(engine.feed("1"), true);
	assert.equal(engine.feed("0"), true);
	assert.equal(engine.feed("g"), true);
	assert.equal(engine.feed("g"), true);
	assert.equal(engine.feed("y"), true);
	assert.equal(engine.feed("f"), true);
	assert.equal(engine.feed("g"), true);
	assert.equal(engine.feed("x"), true);
	assert.deepEqual(calls, [
		["j", 5],
		["0", 1],
		["gg", 10],
		["yf", 1],
		["gx", 1],
	]);

	// Dead-end chord ("g" -> "j") resets and runs "j".
	assert.equal(engine.feed("g"), true);
	assert.equal(engine.feed("j"), true);
	assert.deepEqual(calls.at(-1), ["j", 1]);
}

// 5. Find smartcase & \r regex toggle.
{
	const rLower = mod.parseFindQuery("note");
	assert.equal(rLower.ignoreCase, true);
	const rUpper = mod.parseFindQuery("Note");
	assert.equal(rUpper.ignoreCase, false);
	const rRegex = mod.parseFindQuery("\\rfoo+bar");
	assert.equal(rRegex.test("foooobar"), true);
}

// 6. Verify every BUILTIN_SPECS sequence is wired in src/main.ts, J/K order matches Vimium,
//    and every guest action mapped in src/webview.ts is implemented in src/webview-inject.ts.
{
	const mainSrc = fs.readFileSync("src/main.ts", "utf8");
	for (const spec of mod.BUILTIN_SPECS) {
		const escaped = JSON.stringify(spec.seq).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		assert.ok(
			new RegExp(`seq\\(\\s*${escaped}\\s*,`).test(mainSrc),
			`missing seq(${JSON.stringify(spec.seq)}) in src/main.ts`
		);
	}
	assert.ok(
		mainSrc.includes('seq("J", (c) => this.actions.repeatCommand("workspace:previous-tab", c))'),
		"J must map to previous-tab"
	);
	assert.ok(
		mainSrc.includes('seq("K", (c) => this.actions.repeatCommand("workspace:next-tab", c))'),
		"K must map to next-tab"
	);

	const webviewSrc = fs.readFileSync("src/webview.ts", "utf8");
	const injectSrc = fs.readFileSync("src/webview-inject.ts", "utf8");
	const actionMatches = [...webviewSrc.matchAll(/:\s*"([a-zA-Z]+)"/g)]
		.map((m) => m[1])
		.filter((a) => !["left", "right", "other", "in", "out", "reset", "create", "goto"].includes(a));
	for (const action of new Set(actionMatches)) {
		if (injectSrc.includes(`"${action}"`)) {
			assert.ok(
				injectSrc.includes(`case "${action}":`) || action === "click",
				`webview action ${action} missing switch case in webview-inject.ts`
			);
		}
	}
}

// 7. Verify production bundle's serialized initWebviewVimium has zero external helpers & executes cleanly.
{
	const prodCode = fs.readFileSync("main.js", "utf8");
	const markerIdx = prodCode.indexOf('"__vimiumPlusWebview"');
	assert.ok(markerIdx > 0, "main.js must contain initWebviewVimium");
	const fnStart = prodCode.lastIndexOf("function ", markerIdx);
	let depth = 0;
	let i = prodCode.indexOf("{", fnStart);
	let fnEnd = -1;
	for (; i < prodCode.length; i++) {
		if (prodCode[i] === "{") depth++;
		else if (prodCode[i] === "}") {
			depth--;
			if (depth === 0) {
				fnEnd = i + 1;
				break;
			}
		}
	}
	const fnSrc = prodCode.slice(fnStart, fnEnd);
	const dunderMatches = fnSrc.match(/__[a-zA-Z0-9_]+/g) || [];
	assert.deepEqual(
		[...new Set(dunderMatches)].sort(),
		["__vimiumPlusWebview", "__vimium_plus__"],
		"serialized initWebviewVimium must not reference external helpers"
	);

	// Smoke-run serialized guest script in a minimal DOM mock.
	const fakeWindow = {
		addEventListener() {},
		removeEventListener() {},
		setTimeout,
		clearTimeout,
	};
	const fakeDoc = {
		activeElement: null,
		createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
		documentElement: { appendChild() {} },
	};
	const runner = new Function(
		"window",
		"document",
		`return (${fnSrc});`
	);
	const guestFn = runner(fakeWindow, fakeDoc);
	guestFn({
		scrollStep: 70,
		hintChars: "sadf",
		hintFontSize: 11,
		chordTimeoutMs: 600,
		nonce: "test-nonce",
		isMac: false,
		keys: { j: "scrollDown", yf: "hintsCopyUrl", gx: "openExternal" },
	});
	assert.equal(typeof fakeWindow.__vimiumPlusWebview.run, "function");
	assert.equal(typeof fakeWindow.__vimiumPlusWebview.destroy, "function");
	fakeWindow.__vimiumPlusWebview.destroy();
}

console.log("all checks passed");
