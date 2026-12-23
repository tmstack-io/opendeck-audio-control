// OpenDeckから起動されるプラグイン本体。WebSocketでイベントを受け、Controllerへ渡す。

import * as audio from "./audio.mjs";
import { Controller } from "./controller.mjs";

// OpenDeckは「-port 57116 -pluginUUID ... -registerEvent registerPlugin -info {...}」の形で引数を渡す。
const args = process.argv.slice(2);
/** @param {string} name */
const arg = (name) => args[args.indexOf(`-${name}`) + 1];
const uuid = arg("pluginUUID");

const socket = new WebSocket(`ws://127.0.0.1:${arg("port")}`);
/** @param {object} message */
const send = (message) => socket.send(JSON.stringify(message));

const controller = new Controller(audio, {
	setState: (context, state) => send({ event: "setState", context, payload: { state } }),
	saveRoutes: (routes) => send({ event: "setGlobalSettings", context: uuid, payload: { routes } }),
});

/** 音声の操作が重ならないよう、1件ずつ順に実行する。 */
let queue = Promise.resolve();

/**
 * 処理を順番待ちに入れる。失敗はログに残し、キーが分かる場合は警告表示を出して続行する。
 * @param {() => Promise<void>} task
 * @param {string} [context]
 */
function enqueue(task, context) {
	queue = queue.then(task).catch((error) => {
		console.error(error);
		if (context) send({ event: "showAlert", context });
	});
}

/**
 * 設定画面へ、選択肢になる出力デバイスとアプリの一覧を送る。
 * @param {string} context
 */
async function sendChoices(context) {
	const [{ sinks }, apps] = await Promise.all([audio.snapshot(), audio.listApps()]);
	send({ event: "sendToPropertyInspector", context, payload: { sinks, apps } });
}

// OpenDeckは、プラグイン停止中に起きたイベントを接続のたびに再送する。
// 停止中のキー押下が起動時に実行されないよう、接続直後のキー押下は無視する。
let acceptKeysAt = Infinity;

socket.addEventListener("open", () => {
	send({ event: arg("registerEvent"), uuid });
	send({ event: "getGlobalSettings", context: uuid });
	acceptKeysAt = Date.now() + 1000;
});

socket.addEventListener("message", ({ data }) => {
	const { event, action, context, payload } = JSON.parse(data);
	switch (event) {
		case "didReceiveGlobalSettings":
			controller.routes = payload.settings.routes ?? {};
			enqueue(() => controller.sync());
			break;
		case "willAppear":
		case "didReceiveSettings":
			controller.instances.set(context, { action, settings: payload.settings, state: payload.state });
			enqueue(() => controller.sync());
			break;
		case "willDisappear":
			controller.instances.delete(context);
			break;
		case "keyDown":
			if (Date.now() >= acceptKeysAt) enqueue(() => controller.press(context), context);
			break;
		case "sendToPlugin":
		case "propertyInspectorDidAppear":
			enqueue(() => sendChoices(context));
			break;
	}
});

socket.addEventListener("close", () => process.exit(0));

// 音声の変化は短時間に連続して届くため、まとめて1回だけ同期する。
let timer;
audio.subscribe(() => {
	clearTimeout(timer);
	timer = setTimeout(() => enqueue(() => controller.sync()), 100);
});
