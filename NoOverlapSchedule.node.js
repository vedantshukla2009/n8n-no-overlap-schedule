'use strict';
// n8n trigger: starts a run, waits until it has finished, waits a little, then starts the next one.
// Runs of the workflow can therefore never overlap, however long one takes.

const seconds = (displayName, name, value, description) => ({
	displayName, name, type: 'number', default: value, typeOptions: { minValue: 1 }, description,
});

class NoOverlapSchedule {
	constructor() {
		this.description = {
			displayName: 'Schedule (No Overlap)',
			name: 'noOverlapSchedule',
			icon: 'fa:clock',
			iconColor: 'green',
			group: ['trigger', 'schedule'],
			version: 1,
			description: 'Starts the next run only after the previous one has finished',
			subtitle: '={{ "every " + $parameter["betweenRuns"] + " s, after the last run" }}',
			defaults: { name: 'Schedule (No Overlap)' },
			inputs: [],
			outputs: ['main'],
			properties: [
				seconds('Seconds Between Runs', 'betweenRuns', 10, 'Counted from the end of the previous run'),
				seconds('Seconds After a Failed Run', 'afterFailure', 60, 'A longer wait, so that an outage does not fill the run history'),
				seconds('Seconds Before the First Run', 'firstRun', 120, 'Counted from publishing the workflow or starting n8n. Gives a run that was still busy time to finish.'),
				seconds('Longest Wait for a Run (Minutes)', 'longestRun', 15, 'If n8n never reports the end of a run, the next one starts after this time. Keep it longer than the workflow\'s own timeout.'),
			],
		};
	}

	async trigger() {
		const setting = (name) => Math.max(1, Number(this.getNodeParameter(name)) || 1);
		const item = () => [this.helpers.returnJsonArray([{ startedAt: new Date().toISOString() }])];

		// "Execute workflow" in the editor: one run, straight away.
		if (this.getMode() === 'manual') {
			return { manualTriggerFunction: async () => { this.emit(item()); } };
		}

		const betweenRuns = setting('betweenRuns') * 1000;
		const afterFailure = setting('afterFailure') * 1000;
		const longestRun = setting('longestRun') * 60 * 1000;
		let timer;
		let stopped = false;

		const run = async () => {
			let ok = false;
			let limit;
			try {
				const done = this.helpers.createDeferredPromise();
				this.emit(item(), undefined, done);
				const result = await Promise.race([
					done.promise,
					new Promise((resolve) => { limit = setTimeout(() => resolve('no answer'), longestRun); }),
				]);
				if (result === 'no answer') this.logger.warn('Schedule (No Overlap): the last run never reported its end. Starting the next one.');
				else ok = !!result && (result.status === 'success' || (result.status === undefined && result.finished === true));
			} catch (error) {
				this.logger.warn(`Schedule (No Overlap): the last run failed: ${error && error.message}`);
			} finally {
				clearTimeout(limit);
			}
			plan(ok ? betweenRuns : afterFailure);
		};
		const plan = (wait) => { if (!stopped) timer = setTimeout(run, wait); };

		plan(setting('firstRun') * 1000);
		return { closeFunction: async () => { stopped = true; clearTimeout(timer); } };
	}
}

module.exports = { NoOverlapSchedule };
