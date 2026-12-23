// pactl経由でPipeWire（PulseAudio互換層）を操作する。

import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// pactlは見出しや状態を翻訳して出力するため、Cロケールで実行する。
const env = { ...process.env, LC_ALL: "C" };

/** アプリ選択に出さない、音声基盤側のクライアント。 */
const SYSTEM_CLIENTS = new Set(["pipewire", "wireplumber", "pactl", "quickshell", "xdg-desktop-portal", "xdg-desktop-portal-hyprland"]);

/**
 * pactlを実行して標準出力を返す。
 * @param {...string} args
 * @returns {Promise<string>}
 */
async function pactl(...args) {
	const { stdout } = await execFileAsync("pactl", args, { env });
	return stdout;
}

/**
 * @param {"sinks" | "sink-inputs" | "clients"} kind
 * @returns {Promise<any[]>}
 */
async function list(kind) {
	return JSON.parse(await pactl("-f", "json", "list", kind));
}

/**
 * アプリを識別するキー。実行ファイル名を優先し、なければアプリ名を使う。
 * @param {Record<string, string>} props
 * @returns {string | undefined}
 */
function appKey(props) {
	return props["application.process.binary"] || props["application.name"];
}

/**
 * @typedef {{ name: string, label: string }} Sink
 * @typedef {{ id: number, sink: string | undefined, app: string }} Stream
 * @typedef {{ defaultSink: string, sinks: Sink[], streams: Stream[] }} Snapshot
 */

/**
 * 出力デバイス、アプリの再生ストリーム、既定の出力をまとめて取得する。
 * アプリを識別できないストリーム（DSPフィルタの出力など）は含めない。
 * @returns {Promise<Snapshot>}
 */
export async function snapshot() {
	const [sinks, inputs, defaultSink] = await Promise.all([list("sinks"), list("sink-inputs"), pactl("get-default-sink")]);
	const sinkNames = new Map(sinks.map((sink) => [sink.index, sink.name]));
	return {
		defaultSink: defaultSink.trim(),
		sinks: sinks.map((sink) => ({ name: sink.name, label: sink.description })),
		streams: inputs.map((input) => ({ id: input.index, sink: sinkNames.get(input.sink), app: appKey(input.properties) })).filter((stream) => stream.app),
	};
}

/**
 * 音声に接続しているアプリの一覧を取得する。
 * @returns {Promise<{ key: string, label: string }[]>}
 */
export async function listApps() {
	const [clients, inputs] = await Promise.all([list("clients"), list("sink-inputs")]);
	const apps = new Map();
	for (const { properties } of [...clients, ...inputs]) {
		const key = appKey(properties);
		if (!key || SYSTEM_CLIENTS.has(key)) continue;
		const name = properties["application.name"];
		apps.set(key, name && name !== key ? `${name} (${key})` : key);
	}
	return [...apps].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** @param {string} sink */
export async function setDefaultSink(sink) {
	await pactl("set-default-sink", sink);
}

/**
 * ストリームを出力デバイスへ移す。移動先が既定の出力なら、以後は既定の出力に追従する。
 * @param {number} id
 * @param {string} sink
 */
export async function moveStream(id, sink) {
	await pactl("move-sink-input", String(id), sink);
}

/** @param {number} percent */
export async function setMasterVolume(percent) {
	await pactl("set-sink-volume", "@DEFAULT_SINK@", `${percent}%`);
}

/**
 * @param {number} id
 * @param {number} percent
 */
export async function setStreamVolume(id, percent) {
	await pactl("set-sink-input-volume", String(id), `${percent}%`);
}

/**
 * 出力デバイス、再生ストリーム、既定の出力の変化を監視する。
 * 音声サーバーの再起動で監視が切れたら、2秒後に張り直す。
 * @param {() => void} onChange
 */
export function subscribe(onChange) {
	// pactlはSIGPIPEを無視するため、プラグインが強制終了されると監視だけが残り続ける。
	// setprivで「親が死んだらSIGTERM」を付けて起動する。
	const child = spawn("setpriv", ["--pdeathsig", "TERM", "pactl", "subscribe"], { env, stdio: ["ignore", "pipe", "inherit"] });
	createInterface({ input: child.stdout }).on("line", (line) => {
		// クライアントの増減は自分のpactl実行でも起きるため、対象を絞る。
		if (/ on (sink|sink-input|server) #/.test(line)) onChange();
	});
	child.on("exit", (code) => {
		console.error(`pactl subscribeが終了した（code=${code}）。2秒後に再接続する`);
		setTimeout(() => {
			subscribe(onChange);
			onChange();
		}, 2000);
	});
}
