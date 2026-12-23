// キーの設定と音声の状態から、切り替え・音量・キー表示を決める。

export const OUTPUT_ACTION = "local.audiocontrol.output";
export const VOLUME_ACTION = "local.audiocontrol.volume";

/**
 * @typedef {import("./audio.mjs")} Audio
 * @typedef {{ setState(context: string, state: number): void, saveRoutes(routes: Record<string, string>): void }} Deck
 * @typedef {{ action: string, settings: { sink?: string, app?: string, volume?: number }, state?: number }} Instance
 */

export class Controller {
	/** 配置されているキー。contextで引く。 @type {Map<string, Instance>} */
	instances = new Map();

	/** アプリ指定の出力先。アプリのキー → 出力デバイス名。 @type {Record<string, string>} */
	routes = {};

	/**
	 * @param {Pick<Audio, "snapshot" | "setDefaultSink" | "moveStream" | "setMasterVolume" | "setStreamVolume">} audio
	 * @param {Deck} deck
	 */
	constructor(audio, deck) {
		this.audio = audio;
		this.deck = deck;
	}

	/**
	 * キーを押したときの処理。
	 * @param {string} context
	 */
	async press(context) {
		const instance = this.instances.get(context);
		if (!instance) throw new Error(`未登録のキー: ${context}`);
		if (instance.action === OUTPUT_ACTION) await this.#switchOutput(instance.settings);
		else await this.#setVolume(instance.settings);
		await this.sync();
	}

	/**
	 * アプリ指定の出力先を実際のストリームに適用し、キーの点灯状態を更新する。
	 * 後から鳴り始めた音や、他の手段による切り替えにも、音声の変化のたびにこれで追従する。
	 */
	async sync() {
		const { defaultSink, sinks, streams } = await this.audio.snapshot();
		const connected = new Set(sinks.map((sink) => sink.name));
		for (const stream of streams) {
			const target = this.routes[stream.app];
			if (target && target !== stream.sink && connected.has(target)) await this.audio.moveStream(stream.id, target);
		}
		for (const [context, instance] of this.instances) {
			if (instance.action !== OUTPUT_ACTION) continue;
			const { sink, app } = instance.settings;
			const state = sink && (app ? this.routes[app] : defaultSink) === sink ? 1 : 0;
			if (instance.state === state) continue;
			instance.state = state;
			this.deck.setState(context, state);
		}
	}

	/** @param {Instance["settings"]} settings */
	async #switchOutput({ sink, app }) {
		if (!sink) throw new Error("出力デバイスが未設定");
		const { defaultSink, sinks, streams } = await this.audio.snapshot();
		if (!sinks.some((candidate) => candidate.name === sink)) throw new Error(`出力デバイスが接続されていない: ${sink}`);

		if (!app) {
			await this.audio.setDefaultSink(sink);
			for (const stream of streams) {
				if (!this.routes[stream.app]) await this.audio.moveStream(stream.id, sink);
			}
			return;
		}

		// 指定中のキーをもう一度押したら解除し、既定の出力へ戻す。
		const release = this.routes[app] === sink;
		if (release) delete this.routes[app];
		else this.routes[app] = sink;
		this.deck.saveRoutes(this.routes);
		for (const stream of streams) {
			if (stream.app === app) await this.audio.moveStream(stream.id, release ? defaultSink : sink);
		}
	}

	/** @param {Instance["settings"]} settings */
	async #setVolume({ volume, app }) {
		if (!Number.isInteger(volume) || volume < 0 || volume > 100) throw new Error(`音量の設定値が不正: ${volume}`);
		if (!app) {
			await this.audio.setMasterVolume(volume);
			return;
		}
		const { streams } = await this.audio.snapshot();
		const targets = streams.filter((stream) => stream.app === app);
		if (targets.length === 0) throw new Error(`再生中の音声がない: ${app}`);
		for (const stream of targets) await this.audio.setStreamVolume(stream.id, volume);
	}
}
