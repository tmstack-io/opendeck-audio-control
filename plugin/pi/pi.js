// 設定画面（Property Inspector）の共通処理。
// 入力欄はid="sink" / "app" / "volume"のうち、そのアクションが持つものだけを置く。

/**
 * プルダウンの選択肢を入れ替える。保存済みの値が一覧にないとき（未接続のデバイスなど）は、
 * 選択が消えないよう、その値を選択肢として残す。
 * @param {HTMLSelectElement} select
 * @param {{ value: string, label: string }[]} choices
 * @param {string} selected
 */
function fill(select, choices, selected) {
	const fixed = [...select.options].filter((option) => option.dataset.fixed !== undefined);
	if (selected && !choices.some((choice) => choice.value === selected)) choices = [...choices, { value: selected, label: `${selected}（未接続）` }];
	select.replaceChildren(...fixed, ...choices.map((choice) => new Option(choice.label, choice.value)));
	select.value = selected;
}

/** OpenDeckが設定画面の読み込み後に呼ぶ、接続用の関数。 */
window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const { action, context, payload } = JSON.parse(actionInfo);
	const settings = payload.settings;
	const sink = document.getElementById("sink");
	const app = document.getElementById("app");
	const volume = document.getElementById("volume");

	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	const send = (message) => socket.send(JSON.stringify(message));
	const save = () => send({ event: "setSettings", context, payload: settings });

	socket.onopen = () => {
		send({ event: registerEvent, uuid });
		if (volume && settings.volume === undefined) {
			settings.volume = Number(volume.value);
			save();
		}
		send({ event: "sendToPlugin", action, context, payload: {} });
	};

	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		if (message.event !== "sendToPropertyInspector") return;
		const { sinks, apps } = message.payload;
		if (sink) fill(sink, sinks.map(({ name, label }) => ({ value: name, label })), settings.sink ?? "");
		fill(app, apps.map(({ key, label }) => ({ value: key, label })), settings.app ?? "");
	};

	for (const select of [sink, app]) {
		select?.addEventListener("change", () => {
			settings[select.id] = select.value || undefined;
			save();
		});
	}

	if (volume) {
		const display = document.getElementById("volume-display");
		const show = () => (display.textContent = volume.value);
		volume.value = settings.volume ?? volume.value;
		show();
		volume.addEventListener("input", show);
		volume.addEventListener("change", () => {
			settings.volume = Number(volume.value);
			save();
		});
	}
};
