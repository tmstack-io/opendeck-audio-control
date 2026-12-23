import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { Controller, OUTPUT_ACTION, VOLUME_ACTION } from "../plugin/controller.mjs";

/**
 * PipeWireの挙動を模した音声の代役。
 * 既定の出力へ移したストリームは以後既定に追従し、それ以外へ移したストリームはそこに留まる。
 */
class FakeAudio {
	defaultSink = "speaker";
	sinks = ["speaker", "phones", "hdmi"];
	/** @type {{ id: number, app: string, sink: string, follows: boolean, volume?: number }[]} */
	streams = [];
	masterVolume = undefined;

	/** @param {string} app @param {number} id */
	play(app, id) {
		this.streams.push({ id, app, sink: this.defaultSink, follows: true });
	}

	/** @param {number} id */
	sinkOf(id) {
		return this.streams.find((stream) => stream.id === id).sink;
	}

	async snapshot() {
		return {
			defaultSink: this.defaultSink,
			sinks: this.sinks.map((name) => ({ name, label: name })),
			streams: this.streams.map(({ id, app, sink }) => ({ id, app, sink })),
		};
	}

	async setDefaultSink(sink) {
		this.defaultSink = sink;
		for (const stream of this.streams) if (stream.follows) stream.sink = sink;
	}

	async moveStream(id, sink) {
		const stream = this.streams.find((candidate) => candidate.id === id);
		stream.sink = sink;
		stream.follows = sink === this.defaultSink;
	}

	async setMasterVolume(percent) {
		this.masterVolume = percent;
	}

	async setStreamVolume(id, percent) {
		this.streams.find((stream) => stream.id === id).volume = percent;
	}
}

let audio, controller, states, saved;

beforeEach(() => {
	audio = new FakeAudio();
	states = {};
	saved = undefined;
	controller = new Controller(audio, {
		setState: (context, state) => (states[context] = state),
		saveRoutes: (routes) => (saved = { ...routes }),
	});
	audio.play("chrome", 1);
	audio.play("Discord", 2);
	controller.instances.set("speaker", { action: OUTPUT_ACTION, settings: { sink: "speaker" } });
	controller.instances.set("phones", { action: OUTPUT_ACTION, settings: { sink: "phones" } });
	controller.instances.set("discord-phones", { action: OUTPUT_ACTION, settings: { sink: "phones", app: "Discord" } });
});

test("アプリ未指定のキーは既定の出力を切り替え、再生中の音も移す", async () => {
	await controller.press("phones");
	assert.equal(audio.defaultSink, "phones");
	assert.equal(audio.sinkOf(1), "phones");
	assert.equal(audio.sinkOf(2), "phones");
	assert.deepEqual(states, { speaker: 0, phones: 1, "discord-phones": 0 });
});

test("アプリ指定のキーはそのアプリの音だけを移し、既定の出力を切り替えても留まる", async () => {
	await controller.press("discord-phones");
	assert.equal(audio.sinkOf(1), "speaker");
	assert.equal(audio.sinkOf(2), "phones");
	assert.deepEqual(saved, { Discord: "phones" });
	assert.equal(states["discord-phones"], 1);

	controller.instances.set("hdmi", { action: OUTPUT_ACTION, settings: { sink: "hdmi" } });
	await controller.press("hdmi");
	assert.equal(audio.sinkOf(1), "hdmi");
	assert.equal(audio.sinkOf(2), "phones");
});

test("点灯中のアプリ指定キーをもう一度押すと解除し、既定の出力に追従する", async () => {
	await controller.press("discord-phones");
	await controller.press("discord-phones");
	assert.deepEqual(saved, {});
	assert.equal(audio.sinkOf(2), "speaker");
	assert.equal(states["discord-phones"], 0);

	await controller.press("phones");
	assert.equal(audio.sinkOf(2), "phones");
});

test("アプリ指定は、後から鳴り始めた音にも同期で適用される", async () => {
	await controller.press("discord-phones");
	audio.play("Discord", 3);
	await controller.sync();
	assert.equal(audio.sinkOf(3), "phones");
});

test("指定先が既定の出力と同じでも、既定を切り替えた後は指定先に戻る", async () => {
	await controller.press("phones");
	await controller.press("discord-phones");
	await controller.press("speaker");
	assert.equal(audio.sinkOf(1), "speaker");
	assert.equal(audio.sinkOf(2), "phones");
});

test("指定先のデバイスが未接続の間は、アプリの音を動かさない", async () => {
	await controller.press("discord-phones");
	audio.sinks = ["speaker"];
	audio.streams.find((stream) => stream.id === 2).sink = "speaker";
	await controller.sync();
	assert.equal(audio.sinkOf(2), "speaker");
});

test("未接続・未設定の出力デバイスはエラーにする", async () => {
	controller.instances.set("gone", { action: OUTPUT_ACTION, settings: { sink: "usb-dac" } });
	controller.instances.set("empty", { action: OUTPUT_ACTION, settings: {} });
	await assert.rejects(controller.press("gone"), /接続されていない/);
	await assert.rejects(controller.press("empty"), /未設定/);
	assert.equal(audio.defaultSink, "speaker");
});

test("音量キーは、アプリ未指定ならマスタ、指定ありならそのアプリの音量を設定値にする", async () => {
	controller.instances.set("master", { action: VOLUME_ACTION, settings: { volume: 30 } });
	controller.instances.set("discord", { action: VOLUME_ACTION, settings: { volume: 80, app: "Discord" } });
	await controller.press("master");
	await controller.press("discord");
	assert.equal(audio.masterVolume, 30);
	assert.deepEqual(audio.streams.map((stream) => stream.volume), [undefined, 80]);
});

test("音量キーは、指定アプリが再生中でなければエラーにする", async () => {
	controller.instances.set("slack", { action: VOLUME_ACTION, settings: { volume: 50, app: "slack" } });
	await assert.rejects(controller.press("slack"), /再生中の音声がない/);
});
