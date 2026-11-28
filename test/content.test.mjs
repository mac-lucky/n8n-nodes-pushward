import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { PushWard } from '../dist/nodes/PushWard/PushWard.node.js';
import { activityTemplates } from '../dist/nodes/PushWard/resources/activity/templates.js';
import { widgetTemplates } from '../dist/nodes/PushWard/resources/widget/templates.js';
import { mapContent, toRfc3339, toUnixSeconds } from '../dist/nodes/PushWard/shared/mappers.js';

const { NodeHelpers } = createRequire(import.meta.url)('n8n-workflow');

const { description } = new PushWard();

const activity = (name, values) =>
	mapContent(activityTemplates, name, values, (value) => toUnixSeconds(value, 'UTC'));
const widget = (name, values) =>
	mapContent(widgetTemplates, name, values, (value) => toRfc3339(value, 'UTC'));

const operationsOf = (resource) =>
	description.properties.find(
		({ name, displayOptions }) =>
			name === 'operation' && displayOptions.show.resource[0] === resource,
	).options;

const operation = (resource, value) =>
	operationsOf(resource).find((option) => option.value === value);

const mergePatch = { 'Content-Type': 'application/merge-patch+json' };

const context = (parameters, helpers = {}) => ({
	getNode: () => ({ id: '1', name: 'PushWard', type: 'x', typeVersion: 1, position: [0, 0] }),
	getNodeParameter: (name, fallback) => parameters[name] ?? fallback,
	getTimezone: () => 'UTC',
	helpers,
});

async function requestFor({ routing }, parameters, helpers) {
	let request = { body: { ...routing.request.body }, headers: { ...routing.request.headers } };
	for (const preSend of routing.send.preSend) {
		request = await preSend.call(context(parameters, helpers), request);
	}
	return request;
}

// every template with the wire keys its required fields must reach
const activityCases = {
	alert: [{ alertSeverity: 'critical' }, { severity: 'critical' }],
	approval: [
		{
			approvalOptions: {
				item: [
					{ id: 'yes', title: 'Yes' },
					{ id: 'no', title: 'No' },
				],
			},
		},
		{
			options: [
				{ id: 'yes', title: 'Yes' },
				{ id: 'no', title: 'No' },
			],
		},
	],
	board: [
		{ boardTiles: { item: [{ label: 'CPU', value: '42', trend: '' }] } },
		{ tiles: [{ label: 'CPU', value: '42' }] },
	],
	// an item left on None carries no checked, so a PATCH keeps the stored tick
	checklist: [
		{
			checklistItems: {
				item: [
					{ id: 'milk', label: 'Milk', checked: 'true' },
					{ id: 'eggs', label: 'Eggs', checked: '' },
					{ id: 'bread', label: 'Bread', checked: 'false' },
				],
			},
		},
		{
			items: [
				{ id: 'milk', label: 'Milk', checked: true },
				{ id: 'eggs', label: 'Eggs' },
				{ id: 'bread', label: 'Bread', checked: false },
			],
		},
	],
	code: [{ codeCode: '482 913' }, { code: '482 913' }],
	countdown: [{}, {}],
	gauge: [
		{ gaugeValue: 5, gaugeMinValue: 1, gaugeMaxValue: 10 },
		{ value: 5, min_value: 1, max_value: 10 },
	],
	generic: [{}, {}],
	log: [{ logLines: { item: [{ text: 'started', level: '' }] } }, { lines: [{ text: 'started' }] }],
	media: [{}, {}],
	// a row left on None and without progress carries neither key
	queue: [
		{ queueRows: { item: [{ label: 'ubuntu.iso', status: '', progress: '', value: '' }] } },
		{ rows: [{ label: 'ubuntu.iso' }] },
	],
	steps: [
		{ stepsTotalSteps: 4, stepsCurrentStep: 1 },
		{ total_steps: 4, current_step: 1 },
	],
	timeline: [{ timelineValue: { item: [{ name: 'cpu', value: 42 }] } }, { value: { cpu: 42 } }],
};

const widgetCases = {
	battery: [
		{ batteryDevices: { item: [{ name: 'Phone', level: 80 }] } },
		{ devices: [{ name: 'Phone', level: 80 }] },
	],
	countdown: [
		{ countdownEndDate: '2026-11-20T18:00:00Z' },
		{ end_date: '2026-11-20T18:00:00.000Z' },
	],
	flow: [{ flowFlow: '{"output":{"rate":1}}' }, { flow: { output: { rate: 1 } } }],
	gauge: [
		{ gaugeValue: 5, gaugeMinValue: 1, gaugeMaxValue: 10 },
		{ value: 5, min_value: 1, max_value: 10 },
	],
	heatmap: [{ heatmapCells: '3, 0, , null, 5, 2, 8' }, { cells: [3, 0, null, null, 5, 2, 8] }],
	progress: [{ progressValue: 0.5 }, { value: 0.5 }],
	schedule: [
		{ schedulePeriods: { item: [{ start: '2026-11-20T18:00:00Z', value: 3, level: '' }] } },
		{ periods: [{ start: '2026-11-20T18:00:00.000Z', value: 3 }] },
	],
	stat_list: [
		{ statListStatRows: { item: [{ label: 'Up', value: '99' }] } },
		{ stat_rows: [{ label: 'Up', value: '99' }] },
	],
	status: [{}, {}],
	trend: [
		{ trendValue: 2, trendPoints: '1, 2.5' },
		{ value: 2, points: [1, 2.5] },
	],
	value: [{}, {}],
};

test('both resources cover all their templates and operations', () => {
	const values = (list) => list.map(({ value }) => value).sort();

	assert.deepEqual(values(activityTemplates), Object.keys(activityCases).sort());
	assert.deepEqual(values(widgetTemplates), Object.keys(widgetCases).sort());
	assert.deepEqual(values(operationsOf('activity')), [
		'delete',
		'end',
		'get',
		'getAll',
		'start',
		'update',
	]);
	assert.deepEqual(values(operationsOf('widget')), ['create', 'delete', 'get', 'getAll', 'update']);
});

test('notification stays the default resource', () => {
	const resource = description.properties.find(({ name }) => name === 'resource');
	assert.equal(resource.default, 'notification');
	assert.deepEqual(
		resource.options.map(({ value }) => value),
		['account', 'email', 'activity', 'mute', 'notification', 'scheduledNotification', 'widget'],
	);
});

for (const [name, [values, wire]] of Object.entries(activityCases)) {
	test(`activity ${name} maps its required fields to wire keys`, () => {
		assert.deepEqual(activity(name, values), { template: name, ...wire });
	});
}

for (const [name, [values, wire]] of Object.entries(widgetCases)) {
	test(`widget ${name} maps its required fields to wire keys`, () => {
		assert.deepEqual(widget(name, values), { template: name, ...wire });
	});
}

test('zero values are kept and blank strings dropped', () => {
	assert.deepEqual(
		activity('gauge', { gaugeValue: 0, gaugeMinValue: 0, gaugeMaxValue: 0, gaugeUnit: '' }),
		{
			template: 'gauge',
			value: 0,
			min_value: 0,
			max_value: 0,
		},
	);
	assert.deepEqual(
		activity('generic', { genericProgress: 0, genericSubtitle: '', genericIcon: null }),
		{
			template: 'generic',
			progress: 0,
		},
	);
	assert.deepEqual(widget('progress', { progressValue: 0 }), { template: 'progress', value: 0 });
	assert.deepEqual(widget('trend', { trendValue: 0, trendMinValue: 0, trendPoints: '0, 0' }), {
		template: 'trend',
		value: 0,
		min_value: 0,
		points: [0, 0],
	});
	// a false the user added is sent, the card default is true
	assert.deepEqual(activity('countdown', { countdownShowRuler: false }), {
		template: 'countdown',
		show_ruler: false,
	});
});

test('numbers and booleans from an expression are coerced or refused', () => {
	assert.deepEqual(activity('gauge', { gaugeValue: '7.5', gaugeMinValue: ' ' }), {
		template: 'gauge',
		value: 7.5,
	});
	assert.throws(() => activity('gauge', { gaugeValue: 'hot' }), /Value takes a number, got "hot"/);
	assert.deepEqual(activity('generic', { genericLiveProgress: 'false' }), {
		template: 'generic',
		live_progress: false,
	});
});

test('a number field refuses anything but a number or numeric text', () => {
	for (const gaugeValue of [[], [5], true, {}]) {
		assert.throws(() => activity('gauge', { gaugeValue }), /Value takes a number/);
	}
});

test('a boolean field refuses anything but true or false', () => {
	for (const charging of [1, 'True', 'on']) {
		assert.throws(
			() =>
				widget('battery', { batteryDevices: { item: [{ name: 'Phone', level: 1, charging }] } }),
			/Charging takes true or false/,
		);
	}
	assert.throws(() => activity('countdown', { countdownAlarm: 0 }), /Alarm takes true or false/);
});

test('activity dates become Unix seconds', () => {
	assert.deepEqual(activity('countdown', { countdownEndDate: '2026-11-20T18:00:00Z' }), {
		template: 'countdown',
		end_date: Date.UTC(2026, 10, 20, 18) / 1000,
	});
	assert.deepEqual(
		activity('log', { logLines: { item: [{ text: 'x', at: '2026-11-20T18:00:00.750Z' }] } }).lines,
		[{ text: 'x', at: Date.UTC(2026, 10, 20, 18) / 1000 }],
	);
	assert.equal(
		toUnixSeconds('2026-01-15T10:00:00', 'Europe/Warsaw'),
		Date.UTC(2026, 0, 15, 9) / 1000,
	);
	assert.equal(toUnixSeconds('', 'UTC'), undefined);
	assert.throws(() => activity('countdown', { countdownEndDate: 'soon' }));
});

test('widget dates become RFC 3339', () => {
	assert.deepEqual(widget('progress', { progressStartDate: '2026-11-20T18:00:00Z' }), {
		template: 'progress',
		start_date: '2026-11-20T18:00:00.000Z',
	});
});

test('fixed collections unwrap, blank sub-fields drop and empty rows vanish', () => {
	assert.deepEqual(
		activity('board', {
			boardTiles: {
				item: [
					{ label: 'CPU', value: 0, unit: '', icon: '', color: '', trend: 'up' },
					{ label: '', value: '', unit: '' },
				],
			},
		}),
		{ template: 'board', tiles: [{ label: 'CPU', value: '0', trend: 'up' }] },
	);
	assert.deepEqual(activity('board', { boardTiles: { item: [{ label: '' }] } }), {
		template: 'board',
	});
	assert.deepEqual(activity('board', { boardTiles: {} }), { template: 'board' });
	assert.deepEqual(
		activity('timeline', {
			timelineValue: {
				item: [
					{ name: 'cpu', value: 0 },
					{ name: '', value: 5 },
					{ name: 'mem', value: '' },
				],
			},
			timelineUnits: { item: [{ name: 'cpu', value: '%' }] },
		}),
		{ template: 'timeline', value: { cpu: 0 }, units: { cpu: '%' } },
	);
	assert.deepEqual(
		widget('battery', {
			batteryDevices: { item: [{ name: 'Phone', level: 0, charging: false, icon: '', color: '' }] },
		}).devices,
		[{ name: 'Phone', level: 0, charging: false }],
	);
});

test('comma lists parse and a non-numeric point is refused', () => {
	assert.deepEqual(activity('steps', { stepsStepLabels: 'Build, Test ,, Deploy' }), {
		template: 'steps',
		step_labels: ['Build', 'Test', 'Deploy'],
	});
	assert.deepEqual(widget('trend', { trendPoints: ' 1,2.5 ,-3 ' }).points, [1, 2.5, -3]);
	assert.deepEqual(widget('trend', { trendPoints: [1, '2'] }).points, [1, 2]);
	assert.equal(widget('trend', { trendPoints: ' , ' }).points, undefined);
	assert.equal(widget('trend', { trendPoints: [] }).points, undefined);
	assert.throws(() => widget('trend', { trendPoints: '1,two' }), /got "two"/);
	assert.throws(() => widget('trend', { trendPoints: '1,,3' }), /Points has a blank entry/);
	assert.throws(() => widget('trend', { trendPoints: [1, null, 3] }), /Points has a blank entry/);
});

test('heatmap cells keep a day without data as null', () => {
	assert.deepEqual(widget('heatmap', { heatmapCells: [1, null, 0, '2'] }).cells, [1, null, 0, 2]);
	assert.deepEqual(widget('heatmap', { heatmapCells: '1,,3' }).cells, [1, null, 3]);
	assert.deepEqual(widget('heatmap', { heatmapCells: '1,,3,null' }).cells, [1, null, 3, null]);
	// A typo and a joined list with an empty newest day look alike; either guess moves every day.
	const joined = [1, 2, 3, 4, 5, 6, 7, null].join(',');
	assert.throws(() => widget('heatmap', { heatmapCells: joined }), /Cells ends with an empty entry/);
	assert.throws(() => widget('heatmap', { heatmapCells: '3,0,5,7,' }), /ends with an empty entry/);
	assert.throws(() => widget('heatmap', { heatmapCells: '1,,3, ' }), /ends with an empty entry/);
	assert.throws(() => widget('heatmap', { heatmapCells: ' , ' }), /ends with an empty entry/);
	assert.deepEqual(
		widget('heatmap', { heatmapCells: [1, 2, 3, 4, 5, 6, 7, null] }).cells,
		[1, 2, 3, 4, 5, 6, 7, null],
	);
	// Passed through as typed; the API refuses cells without a number, the node does not decide that.
	assert.deepEqual(
		widget('heatmap', { heatmapCells: Array(7).fill(null) }).cells,
		Array(7).fill(null),
	);
	assert.deepEqual(widget('heatmap', { heatmapCells: ',,,,,,null' }).cells, Array(7).fill(null));
	assert.equal(widget('heatmap', { heatmapCells: ' ' }).cells, undefined);
	assert.equal(widget('heatmap', { heatmapCells: [] }).cells, undefined);
	assert.throws(() => widget('heatmap', { heatmapCells: '1,none' }), /Cells takes a number/);
});

test('a checklist item renders Checked as a blank-first dropdown', () => {
	const items = description.properties.find(({ name }) => name === 'checklistItems');
	const checked = items.options[0].values.find(({ name }) => name === 'checked');
	assert.equal(checked.type, 'options');
	assert.equal(checked.default, '');
	assert.deepEqual(
		checked.options.map(({ value }) => value),
		['', 'true', 'false'],
	);
	assert.throws(
		() =>
			activity('checklist', {
				checklistItems: { item: [{ id: 'a', label: 'A', checked: 'yes' }] },
			}),
		/Checked takes true or false/,
	);
});

test('Extra Content merges last and drops server-owned keys', () => {
	assert.deepEqual(
		activity('gauge', {
			gaugeValue: 1,
			gaugeUnit: 'mapped',
			extraContent: '{"unit":"extra","tap_action":{"url":"https://example.com"},"answer":{"x":1}}',
		}),
		{ template: 'gauge', value: 1, unit: 'extra', tap_action: { url: 'https://example.com' } },
	);
	assert.deepEqual(widget('value', { extraContent: { tap_action: { url: 'x' } } }), {
		template: 'value',
		tap_action: { url: 'x' },
	});
	assert.deepEqual(activity('generic', { extraContent: '' }), { template: 'generic' });
	assert.deepEqual(activity('generic', { extraContent: '{}' }), { template: 'generic' });
});

for (const [label, extraContent, message] of [
	['invalid JSON', '{nope', /not valid JSON/],
	['a JSON array', '[1]', /must be a JSON object/],
	['JSON null', 'null', /must be a JSON object/],
	['a JSON number', '1', /must be a JSON object/],
]) {
	test(`Extra Content as ${label} is refused`, () => {
		assert.throws(() => activity('generic', { extraContent }), message);
	});
}

test('a Flow value that is not a JSON object is refused', () => {
	assert.throws(() => widget('flow', { flowFlow: '[]' }), /Flow \(JSON\) must be a JSON object/);
});

const started = {
	slug: 'build-42',
	name: 'Build 42',
	template: 'gauge',
	gaugeValue: 0,
	gaugeMinValue: 0,
	gaugeMaxValue: 10,
	contentFields: { gaugeUnit: '%' },
	additionalFields: {
		priority: 0,
		endedTtl: 300,
		staleTtl: 600,
		dismissalTtl: 0,
		sound: 'chime',
		target: { recipients: { groups: 'ops' } },
	},
};

test('Start posts the activity first, then returns the merge-patch with ongoing', async () => {
	const calls = [];
	const request = await requestFor(operation('activity', 'start'), started, {
		httpRequestWithAuthentication: async (credential, options) => {
			calls.push({ credential, options });
		},
	});

	assert.deepEqual(calls, [
		{
			credential: 'pushWardApi',
			options: {
				method: 'POST',
				url: 'https://api.pushward.app/activities',
				body: {
					slug: 'build-42',
					name: 'Build 42',
					priority: 0,
					ended_ttl: 300,
					stale_ttl: 600,
					dismissal_ttl: 0,
					target: { groups: ['ops'] },
				},
				json: true,
			},
		},
	]);
	assert.deepEqual(request, {
		body: {
			state: 'ongoing',
			content: { template: 'gauge', value: 0, min_value: 0, max_value: 10, unit: '%' },
			sound: 'chime',
		},
		headers: mergePatch,
	});
});

test('Start without optional fields posts only slug and name', async () => {
	const calls = [];
	await requestFor(
		operation('activity', 'start'),
		{ slug: 'a', name: 'A', template: 'generic' },
		{
			httpRequestWithAuthentication: async (_, options) => {
				calls.push(options.body);
			},
		},
	);
	assert.deepEqual(calls, [{ slug: 'a', name: 'A' }]);
});

test('a failed POST stops Start with a NodeApiError and no PATCH', async () => {
	await assert.rejects(
		requestFor(operation('activity', 'start'), started, {
			httpRequestWithAuthentication: async () => {
				throw new Error('boom');
			},
		}),
		{ name: 'NodeApiError' },
	);
});

test('a value the mapper refuses stops Start before the POST', async () => {
	let posts = 0;
	await assert.rejects(
		requestFor(
			operation('activity', 'start'),
			{ ...started, contentFields: { extraContent: '{nope' } },
			{
				httpRequestWithAuthentication: async () => {
					posts += 1;
				},
			},
		),
		{ name: 'NodeOperationError', message: /not valid JSON/ },
	);
	assert.equal(posts, 0);
});

for (const [template, parameters] of [
	['approval', { approvalOptions: {} }],
	['board', {}],
	['checklist', { checklistItems: { item: [{ id: '', label: '', checked: '' }] } }],
	['code', { codeCode: '' }],
	['log', { logLines: { item: [{ text: '', level: '' }] } }],
	['queue', { queueRows: { item: [{ label: '', status: '', progress: '', value: '' }] } }],
	['timeline', { timelineValue: { item: [{ name: '', value: 1 }] } }],
]) {
	test(`Start refuses ${template} without its required content and sends nothing`, async () => {
		let posts = 0;
		await assert.rejects(
			requestFor(
				operation('activity', 'start'),
				{ slug: 'a', name: 'A', template, ...parameters },
				{
					httpRequestWithAuthentication: async () => {
						posts += 1;
					},
				},
			),
			{ name: 'NodeOperationError', message: /template needs/ },
		);
		assert.equal(posts, 0);
	});
}

test('Extra Content can supply a required key on Start', async () => {
	let posts = 0;
	const tiles = [{ label: 'CPU', value: '42' }];
	const request = await requestFor(
		operation('activity', 'start'),
		{
			slug: 'a',
			name: 'A',
			template: 'board',
			contentFields: { extraContent: JSON.stringify({ tiles }) },
		},
		{
			httpRequestWithAuthentication: async () => {
				posts += 1;
			},
		},
	);
	assert.equal(posts, 1);
	assert.deepEqual(request.body.content, { template: 'board', tiles });
});

test('Create refuses a template without its required content', async () => {
	const create = (parameters) =>
		requestFor(operation('widget', 'create'), { slug: 'a', name: 'A', ...parameters });

	await assert.rejects(create({ template: 'battery' }), {
		name: 'NodeOperationError',
		message: /Battery template needs Devices/,
	});
	await assert.rejects(create({ template: 'flow', flowFlow: '{}' }), {
		name: 'NodeOperationError',
		message: /Flow template needs Flow \(JSON\)/,
	});
	await assert.rejects(create({ template: 'heatmap', heatmapCells: ' ' }), {
		name: 'NodeOperationError',
		message: /Heatmap template needs Cells/,
	});
});

test('each operation sends the dates its resource takes', async () => {
	const at = '2026-11-20T18:00:00Z';
	const seconds = Date.UTC(2026, 10, 20, 18) / 1000;
	const rfc3339 = '2026-11-20T18:00:00.000Z';
	const inContentFields = { template: 'countdown', contentFields: { countdownEndDate: at } };
	const endDate = async (resource, value, parameters) =>
		(
			await requestFor(operation(resource, value), parameters, {
				httpRequestWithAuthentication: async () => {},
			})
		).body.content.end_date;

	assert.equal(
		await endDate('activity', 'start', { slug: 'a', name: 'A', ...inContentFields }),
		seconds,
	);
	assert.equal(await endDate('activity', 'update', inContentFields), seconds);
	assert.equal(
		await endDate('widget', 'create', {
			slug: 'a',
			name: 'A',
			template: 'countdown',
			countdownEndDate: at,
		}),
		rfc3339,
	);
	assert.equal(await endDate('widget', 'update', inContentFields), rfc3339);
});

test('Start, Update and End go out as PATCH', () => {
	for (const [resource, value] of [
		['activity', 'start'],
		['activity', 'update'],
		['activity', 'end'],
		['widget', 'update'],
	]) {
		assert.equal(
			operation(resource, value).routing.request.method,
			'PATCH',
			`${resource} ${value}`,
		);
	}
});

test('Keep Current sends no template, so the stored layout survives', async () => {
	assert.deepEqual(
		await requestFor(operation('activity', 'update'), {
			template: '',
			contentFields: { extraContent: '{"state":"Halfway"}' },
		}),
		{ body: { content: { state: 'Halfway' } }, headers: mergePatch },
	);
	assert.deepEqual(
		await requestFor(operation('widget', 'update'), {
			template: '',
			contentFields: {},
			additionalFields: { name: 'Energy' },
		}),
		{ body: { name: 'Energy' }, headers: mergePatch },
	);
});

test('Update defaults to Keep Current and Start and Create to a real template', () => {
	const defaultOf = (resource, operationName) =>
		description.properties.find(
			({ name, displayOptions }) =>
				name === 'template' &&
				displayOptions.show.resource.includes(resource) &&
				displayOptions.show.operation.includes(operationName),
		).default;

	assert.equal(defaultOf('activity', 'update'), '');
	assert.equal(defaultOf('widget', 'update'), '');
	assert.equal(defaultOf('activity', 'start'), 'generic');
	assert.equal(defaultOf('widget', 'create'), 'value');
});

test('Update sends template plus only the added fields', async () => {
	assert.deepEqual(
		await requestFor(operation('activity', 'update'), {
			template: 'gauge',
			contentFields: { gaugeValue: 0 },
			additionalFields: { sound: 'ding' },
		}),
		{ body: { content: { template: 'gauge', value: 0 }, sound: 'ding' }, headers: mergePatch },
	);
	assert.deepEqual(
		await requestFor(operation('activity', 'update'), { template: 'steps', contentFields: {} }),
		{ body: { content: { template: 'steps' } }, headers: mergePatch },
	);
	assert.deepEqual(
		await requestFor(operation('widget', 'update'), {
			template: 'trend',
			contentFields: { trendUnit: 'kWh' },
			additionalFields: { name: 'Energy', pushThrottle: 60, staleAfter: 3600 },
		}),
		{
			body: {
				content: { template: 'trend', unit: 'kWh' },
				name: 'Energy',
				push_throttle: 60,
				stale_after: 3600,
			},
			headers: mergePatch,
		},
	);
});

test('End sends ended, and dismissal_ttl only when given', async () => {
	assert.deepEqual(
		await requestFor(operation('activity', 'end'), { additionalFields: { dismissalTtl: 0 } }),
		{ body: { state: 'ended', dismissal_ttl: 0 }, headers: mergePatch },
	);
	assert.deepEqual(await requestFor(operation('activity', 'end'), {}), {
		body: { state: 'ended' },
		headers: mergePatch,
	});
});

test('widget Create posts slug, name, content and settings', async () => {
	const { routing } = operation('widget', 'create');

	assert.deepEqual(routing.request, { method: 'POST', url: '/widgets' });
	assert.deepEqual(
		await requestFor(operation('widget', 'create'), {
			slug: 'home',
			name: 'Home',
			template: 'gauge',
			gaugeValue: 0,
			gaugeMinValue: 0,
			gaugeMaxValue: 100,
			additionalFields: {
				pushThrottle: 60,
				staleAfter: 3600,
				target: { recipients: { tags: 'rack' } },
			},
		}),
		{
			body: {
				slug: 'home',
				name: 'Home',
				content: { template: 'gauge', value: 0, min_value: 0, max_value: 100 },
				push_throttle: 60,
				stale_after: 3600,
				target: { tags: ['rack'] },
			},
			headers: {},
		},
	);
});

test('slugs are URL-encoded in every path', () => {
	for (const [resource, values] of [
		['activity', ['delete', 'end', 'get', 'start', 'update']],
		['widget', ['delete', 'get', 'update']],
	]) {
		for (const value of values) {
			assert.match(
				operation(resource, value).routing.request.url,
				/encodeURIComponent\(\$parameter\.slug\)/,
			);
		}
	}
});

test('Get Many unwraps items, and activities page with after', () => {
	const items = { type: 'rootProperty', properties: { property: 'items' } };

	assert.deepEqual(operation('activity', 'getAll').routing.output.postReceive, [items]);
	assert.deepEqual(operation('widget', 'getAll').routing.output.postReceive, [items]);

	const shownFor = (resource) =>
		description.properties.filter(
			({ name, displayOptions }) =>
				['returnAll', 'limit'].includes(name) && displayOptions.show.resource?.[0] === resource,
		);
	assert.equal(shownFor('widget').length, 0);
	const [returnAll] = shownFor('activity');
	assert.deepEqual(returnAll.routing.operations.pagination.properties.request.qs, {
		limit: '={{ $request.qs?.limit }}',
		after: '={{ $response.body?.next_cursor }}',
	});
});

test('Delete returns a confirmation item for the empty response', () => {
	for (const resource of ['activity', 'widget']) {
		assert.deepEqual(operation(resource, 'delete').routing.output.postReceive, [
			{
				type: 'set',
				properties: { value: '={{ { "slug": $parameter.slug, "deleted": true } }}' },
			},
		]);
	}
});

function assertUniqueNames(properties) {
	const seen = new Set();
	for (const property of properties) {
		const key = JSON.stringify([property.name, property.displayOptions]);
		assert.equal(seen.has(key), false, `duplicate ${key}`);
		seen.add(key);
		for (const nested of [property.options, property.values]) {
			if (nested?.[0]?.displayName) assertUniqueNames(nested);
		}
		for (const group of property.options ?? []) {
			if (group.values) assertUniqueNames(group.values);
		}
	}
}

test('generated properties have unique names per display condition', () => {
	assertUniqueNames(description.properties);

	// the two resources share template names, the display conditions tell them apart
	const gauge = description.properties.filter(({ name }) => name === 'gaugeValue');
	assert.deepEqual(
		gauge.map(({ displayOptions }) => displayOptions.show.resource[0]),
		['activity', 'widget'],
	);
});

const requiredByTemplate = (resource, createOperation) => {
	const found = {};
	for (const { name, required, displayOptions } of description.properties) {
		const show = displayOptions?.show;
		if (!required || show?.resource?.[0] !== resource || !show.template) continue;
		assert.deepEqual(show.operation, [createOperation]);
		(found[show.template[0]] ??= []).push(name);
	}
	return found;
};

test('Start and Create require exactly the required fields of the template', () => {
	assert.deepEqual(requiredByTemplate('activity', 'start'), {
		alert: ['alertSeverity'],
		approval: ['approvalOptions'],
		board: ['boardTiles'],
		checklist: ['checklistItems'],
		code: ['codeCode'],
		gauge: ['gaugeValue', 'gaugeMinValue', 'gaugeMaxValue'],
		log: ['logLines'],
		queue: ['queueRows'],
		steps: ['stepsTotalSteps', 'stepsCurrentStep'],
		timeline: ['timelineValue'],
	});
	assert.deepEqual(requiredByTemplate('widget', 'create'), {
		battery: ['batteryDevices'],
		countdown: ['countdownEndDate'],
		flow: ['flowFlow'],
		gauge: ['gaugeValue', 'gaugeMinValue', 'gaugeMaxValue'],
		heatmap: ['heatmapCells'],
		schedule: ['schedulePeriods'],
		stat_list: ['statListStatRows'],
		trend: ['trendValue', 'trendPoints'],
	});
});

const contentFields = (resource, operationValue) =>
	description.properties.find(
		({ name, displayOptions }) =>
			name === 'contentFields' &&
			displayOptions.show.resource[0] === resource &&
			displayOptions.show.operation[0] === operationValue,
	).options;

test('the Content Fields collections hold the optional fields, Update every field', () => {
	const start = contentFields('activity', 'start').map(({ name }) => name);
	const update = contentFields('activity', 'update').map(({ name }) => name);

	assert.equal(start.includes('gaugeValue'), false);
	assert.equal(start.includes('gaugeUnit'), true);
	assert.equal(update.includes('gaugeValue'), true);
	assert.equal(start.includes('extraContent'), true);
	assert.equal(update.includes('extraContent'), true);
	assert.equal(start.includes('approvalUrl'), false);
	assert.equal(update.includes('approvalUrl'), false);
	assert.equal(update.includes('genericUrl'), true);
	assert.equal(update.includes('checklistState'), false);
	assert.equal(start.includes('checklistUrl'), false);
	assert.equal(update.includes('checklistUrl'), false);

	for (const option of contentFields('activity', 'update')) {
		assert.equal(option.required, undefined, option.name);
	}
});

test('Style offers standard, bold and classic on every widget, standard when left alone', () => {
	for (const operationValue of ['create', 'update']) {
		const styles = contentFields('widget', operationValue).filter(
			({ displayName }) => displayName === 'Style',
		);
		const offered = Object.fromEntries(
			styles.map(({ displayOptions, options }) => [
				displayOptions.show['/template'][0],
				options.map(({ value }) => value),
			]),
		);
		assert.deepEqual(Object.keys(offered).sort(), Object.keys(widgetCases).sort());
		for (const [template, values] of Object.entries(offered)) {
			assert.deepEqual(values, ['standard', 'bold', 'classic'], `${operationValue} ${template}`);
		}
		for (const { name, default: picked } of styles) assert.equal(picked, 'standard', name);
	}
});

test('Style by Size is on every widget, Row Density and its sizes only on Stat List', () => {
	const templatesWith = (key) =>
		widgetTemplates
			.filter(({ fields }) => fields.some((field) => field.key === key))
			.map(({ value }) => value)
			.sort();
	assert.deepEqual(templatesWith('style_by_size'), Object.keys(widgetCases).sort());
	assert.deepEqual(templatesWith('density'), ['stat_list']);
	assert.deepEqual(templatesWith('density_by_size'), ['stat_list']);

	for (const operationValue of ['create', 'update']) {
		const shownFor = (displayName) =>
			contentFields('widget', operationValue)
				.filter((field) => field.displayName === displayName)
				.map(({ displayOptions }) => displayOptions.show['/template'][0])
				.sort();
		assert.deepEqual(shownFor('Style by Size'), Object.keys(widgetCases).sort());
		assert.deepEqual(shownFor('Row Density'), ['stat_list']);
		assert.deepEqual(shownFor('Row Density by Size'), ['stat_list']);
	}

	const entry = (name) =>
		contentFields('widget', 'create').find((field) => field.name === name).options[0].values;
	const optionsOf = (values, name) => values.find((field) => field.name === name).options;
	assert.deepEqual(optionsOf(entry('valueStyleBySize'), 'name'), [
		{ name: 'Small', value: 'small' },
		{ name: 'Medium', value: 'medium' },
		{ name: 'Large', value: 'large' },
		{ name: 'Lock Screen', value: 'lock_screen' },
	]);
	assert.deepEqual(
		optionsOf(entry('valueStyleBySize'), 'value').map(({ value }) => value),
		['standard', 'bold', 'classic'],
	);
	assert.deepEqual(
		optionsOf(entry('statListDensityBySize'), 'value').map(({ value }) => value),
		['auto', 'compact', 'comfortable'],
	);
});

test('Style by Size, Row Density and Row Density by Size are sent only when added', async () => {
	const statRows = [{ label: 'Up', value: '99' }];
	const create = (fields) =>
		requestFor(operation('widget', 'create'), {
			slug: 'a',
			name: 'A',
			template: 'stat_list',
			statListStatRows: { item: statRows },
			contentFields: fields,
		});

	assert.deepEqual((await create({})).body.content, { template: 'stat_list', stat_rows: statRows });
	assert.deepEqual(
		(
			await create({
				statListStyleBySize: {
					item: [
						{ name: 'large', value: 'bold' },
						{ name: 'lock_screen', value: 'classic' },
					],
				},
				statListDensity: 'comfortable',
				statListDensityBySize: {
					item: [
						{ name: 'lock_screen', value: 'compact' },
						{ name: 'small', value: 'compact' },
					],
				},
			})
		).body.content,
		{
			template: 'stat_list',
			stat_rows: statRows,
			style_by_size: { large: 'bold', lock_screen: 'classic' },
			density: 'comfortable',
			density_by_size: { lock_screen: 'compact', small: 'compact' },
		},
	);
	// added but left without a size
	assert.deepEqual(
		(await create({ statListStyleBySize: {}, statListDensityBySize: { item: [] } })).body.content,
		{ template: 'stat_list', stat_rows: statRows },
	);
	assert.deepEqual(
		await requestFor(operation('widget', 'update'), {
			template: 'gauge',
			contentFields: { gaugeStyleBySize: { item: [{ name: 'small', value: 'standard' }] } },
		}),
		{
			body: { content: { template: 'gauge', style_by_size: { small: 'standard' } } },
			headers: mergePatch,
		},
	);
	// a density picked under Stat List is never read for another template
	assert.deepEqual(
		await requestFor(operation('widget', 'update'), {
			template: 'value',
			contentFields: {
				statListDensity: 'compact',
				statListDensityBySize: { item: [{ name: 'small', value: 'compact' }] },
			},
		}),
		{ body: { content: { template: 'value' } }, headers: mergePatch },
	);
});

test('a style saved under its 0.3.0 name runs without issues and goes out under the new one', async () => {
	for (const [saved, sent] of [
		['refined', 'standard'],
		['rethink', 'bold'],
		['original', 'classic'],
	]) {
		assert.deepEqual(
			(
				await requestFor(operation('widget', 'create'), {
					slug: 'a',
					name: 'A',
					template: 'status',
					contentFields: { statusStyle: saved },
				})
			).body.content,
			{ template: 'status', style: sent },
		);
		assert.deepEqual(
			await requestFor(operation('widget', 'update'), {
				template: 'value',
				contentFields: { valueStyle: saved },
			}),
			{ body: { content: { template: 'value', style: sent } }, headers: mergePatch },
		);
	}

	// n8n keeps the stored value and does not count it as a parameter issue, so the node still runs
	const parameters = {
		resource: 'widget',
		operation: 'update',
		slug: 'a',
		template: 'value',
		contentFields: { valueStyle: 'refined' },
	};
	const node = {
		id: '1',
		name: 'PushWard',
		type: 'n8n-nodes-pushward.pushWard',
		typeVersion: 1,
		position: [0, 0],
		parameters,
	};
	const resolved = NodeHelpers.getNodeParameters(
		description.properties,
		parameters,
		true,
		false,
		node,
		description,
	);
	assert.deepEqual(resolved.contentFields, { valueStyle: 'refined' });
	assert.equal(
		NodeHelpers.getNodeParametersIssues(
			description.properties,
			{ ...node, parameters: resolved },
			description,
		),
		null,
	);
});

test('a style named like an Object.prototype member is sent as typed', () => {
	for (const typed of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
		assert.deepEqual(
			widget('value', {
				valueStyle: typed,
				valueStyleBySize: { item: [{ name: 'small', value: typed }] },
			}),
			{ template: 'value', style: typed, style_by_size: { small: typed } },
		);
	}
});

test('Style is sent only when added, and Extra Content null clears it on Update', async () => {
	const create = (template, fields) =>
		requestFor(operation('widget', 'create'), {
			slug: 'a',
			name: 'A',
			template,
			contentFields: fields,
		});
	const update = (template, fields) =>
		requestFor(operation('widget', 'update'), { template, contentFields: fields });

	assert.deepEqual((await create('status', {})).body.content, { template: 'status' });
	assert.deepEqual((await create('status', { statusStyle: 'classic' })).body.content, {
		template: 'status',
		style: 'classic',
	});
	// a style picked under another template is never read
	assert.deepEqual((await create('value', { statusStyle: 'classic' })).body.content, {
		template: 'value',
	});
	assert.deepEqual(await update('value', { valueStyle: 'bold' }), {
		body: { content: { template: 'value', style: 'bold' } },
		headers: mergePatch,
	});
	assert.deepEqual(await update('', { extraContent: '{"style": null}' }), {
		body: { content: { style: null } },
		headers: mergePatch,
	});
});

test('a checklist sends auto_end only when the field was added', () => {
	const items = { item: [{ id: 'a', label: 'A', checked: '' }] };
	assert.equal(activity('checklist', { checklistItems: items }).auto_end, undefined);
	assert.equal(
		activity('checklist', { checklistItems: items, checklistAutoEnd: false }).auto_end,
		false,
	);
	for (const operationValue of ['start', 'update']) {
		const field = contentFields('activity', operationValue).find(
			({ name }) => name === 'checklistAutoEnd',
		);
		assert.equal(field.type, 'boolean');
		assert.equal(field.default, true);
	}
});

test('n8n keeps the current template fields and drops another template', () => {
	const parameters = {
		resource: 'activity',
		operation: 'start',
		slug: 'a',
		name: 'A',
		template: 'gauge',
		gaugeValue: 1,
		gaugeMinValue: 0,
		gaugeMaxValue: 2,
		contentFields: { gaugeUnit: '%', timelineScale: 'linear' },
	};
	const node = {
		id: '1',
		name: 'PushWard',
		type: 'n8n-nodes-pushward.pushWard',
		typeVersion: 1,
		position: [0, 0],
		parameters,
	};

	const resolved = NodeHelpers.getNodeParameters(
		description.properties,
		parameters,
		true,
		false,
		node,
		description,
	);
	assert.deepEqual(resolved.contentFields, { gaugeUnit: '%' });
	assert.equal(resolved.gaugeValue, 1);
	assert.equal(
		NodeHelpers.getNodeParametersIssues(
			description.properties,
			{ ...node, parameters: resolved },
			description,
		),
		null,
	);

	const incomplete = { ...resolved, alertSeverity: undefined, template: 'trend' };
	const issues = NodeHelpers.getNodeParametersIssues(
		description.properties,
		{ ...node, parameters: { ...incomplete, resource: 'widget', operation: 'create' } },
		description,
	);
	assert.deepEqual(Object.keys(issues.parameters), ['trendPoints']);
});

test('option lists the linter sorts stay sorted and text stays ASCII', () => {
	const names = (list) => list.map(({ name }) => name);
	const template = (resource) =>
		description.properties.find(
			({ name, displayOptions }) =>
				name === 'template' && displayOptions.show.resource[0] === resource,
		).options;

	for (const resource of ['activity', 'widget']) {
		assert.deepEqual(names(template(resource)), names(template(resource)).slice().sort());
		const fields = contentFields(resource, 'update').map(({ displayName }) => displayName);
		assert.deepEqual(
			fields,
			fields.slice().sort((a, b) => a.localeCompare(b)),
		);
	}
	assert.doesNotMatch(JSON.stringify(description), /[^\x00-\x7F]/);
});

const templatesWith = (templates, key) =>
	templates
		.filter(({ fields }) => fields.some((field) => field.key === key))
		.map(({ value }) => value)
		.sort();

const fieldKeys = (name) =>
	activityTemplates.find(({ value }) => value === name).fields.map(({ key }) => key);

test('a code card sends its fields and offers none the server fills', () => {
	assert.deepEqual(
		activity('code', {
			codeCode: 'A7-K2',
			codeQr: 'https://example.com/pickup/A7K2',
			codeEndDate: '2026-11-20T18:00:00Z',
			codeSensitive: true,
			codeSubtitle: 'Locker 14',
			genericState: 'not read for a code card',
		}),
		{
			template: 'code',
			code: 'A7-K2',
			qr: 'https://example.com/pickup/A7K2',
			end_date: Date.UTC(2026, 10, 20, 18) / 1000,
			sensitive: true,
			subtitle: 'Locker 14',
		},
	);
	assert.throws(
		() => activity('code', { codeCode: '1', codeSensitive: 'yes' }),
		/Sensitive takes true or false/,
	);
	for (const key of ['state', 'progress', 'start_date', 'live_progress', 'url']) {
		assert.equal(fieldKeys('code').includes(key), false, key);
	}
	for (const key of ['state', 'progress']) {
		assert.equal(fieldKeys('queue').includes(key), false, key);
	}
	assert.equal(fieldKeys('queue').includes('url'), true);
});

test('a queue sends every row with its status, progress and value, and its options', async () => {
	assert.deepEqual(
		await requestFor(operation('activity', 'update'), {
			template: 'queue',
			contentFields: {
				queueRows: {
					item: [
						{ label: 'ubuntu.iso', status: 'active', progress: '0.4', value: '12 MB/s' },
						{ label: 'debian.iso', status: 'pending', progress: '', value: '' },
						{ label: 'arch.iso', status: 'failed', progress: 0, value: '' },
						{ label: 'fedora.iso', status: 'done', progress: ' ', value: '2.1 GB' },
					],
				},
				queueRowProgress: 'ring',
				queueOrder: 'status',
				queueAutoEnd: false,
				queueUrl: 'https://example.com/downloads',
			},
		}),
		{
			body: {
				content: {
					template: 'queue',
					rows: [
						{ label: 'ubuntu.iso', status: 'active', progress: 0.4, value: '12 MB/s' },
						{ label: 'debian.iso', status: 'pending' },
						{ label: 'arch.iso', status: 'failed', progress: 0 },
						{ label: 'fedora.iso', status: 'done', value: '2.1 GB' },
					],
					row_progress: 'ring',
					order: 'status',
					auto_end: false,
					url: 'https://example.com/downloads',
				},
			},
			headers: mergePatch,
		},
	);
	assert.throws(
		() => activity('queue', { queueRows: { item: [{ label: 'a', progress: 'half' }] } }),
		/Progress takes a number, got "half"/,
	);
	assert.equal(activity('queue', { queueRows: { item: [{ label: 'a' }] } }).auto_end, undefined);
});

test('a queue row offers Status with a blank first and Progress as a text box', () => {
	const values = description.properties.find(({ name }) => name === 'queueRows').options[0].values;
	const field = (name) => values.find((value) => value.name === name);
	assert.deepEqual(
		field('status').options.map(({ value }) => value),
		['', 'active', 'pending', 'done', 'failed'],
	);
	assert.equal(field('status').default, '');
	assert.equal(field('progress').type, 'string');
	assert.equal(field('progress').default, '');
	for (const operationValue of ['start', 'update']) {
		const options = (name) =>
			contentFields('activity', operationValue)
				.find((option) => option.name === name)
				.options.map(({ value }) => value);
		assert.deepEqual(options('queueRowProgress'), ['bar', 'ring']);
		assert.deepEqual(options('queueOrder'), ['sender', 'status']);
	}
});

test('gauge thresholds go out as value, label and color, on the gauge only', () => {
	assert.deepEqual(
		activity('gauge', {
			gaugeValue: 19.5,
			gaugeMinValue: 10,
			gaugeMaxValue: 30,
			gaugeThresholds: {
				item: [
					{ value: 21, label: 'Target', color: '' },
					{ value: 0, label: '', color: 'red' },
				],
			},
		}).thresholds,
		[
			{ value: 21, label: 'Target' },
			{ value: 0, color: 'red' },
		],
	);
	assert.deepEqual(templatesWith(activityTemplates, 'thresholds'), ['gauge']);
	assert.throws(
		() => activity('gauge', { gaugeThresholds: { item: [{ value: 'warm' }] } }),
		/Value takes a number, got "warm"/,
	);
});

test('Segments is on progress and gauge only, and sent only when added', () => {
	assert.deepEqual(templatesWith(widgetTemplates, 'segments'), ['gauge', 'progress']);
	assert.deepEqual(widget('progress', { progressValue: 0.5, progressSegments: 5 }), {
		template: 'progress',
		value: 0.5,
		segments: 5,
	});
	assert.deepEqual(
		widget('gauge', { gaugeValue: 1, gaugeMinValue: 0, gaugeMaxValue: 2, gaugeSegments: '3' }),
		{ template: 'gauge', value: 1, min_value: 0, max_value: 2, segments: 3 },
	);
	assert.equal(widget('progress', { progressValue: 0.5 }).segments, undefined);
	// a count picked under Progress is never read for another template
	assert.deepEqual(widget('value', { progressSegments: 5 }), { template: 'value' });
	for (const name of ['progressSegments', 'gaugeSegments']) {
		const field = contentFields('widget', 'create').find((option) => option.name === name);
		assert.deepEqual(field.typeOptions, { minValue: 2, maxValue: 10 });
		assert.equal(field.default, 4);
	}
});

test('a status widget sends its checks in order next to its label and severity', async () => {
	assert.deepEqual(
		(
			await requestFor(operation('widget', 'create'), {
				slug: 'rack',
				name: 'Rack',
				template: 'status',
				contentFields: {
					statusLabel: 'Backups late',
					statusSeverity: 'warning',
					statusChecks: {
						item: [
							{ label: 'Disks', severity: 'success' },
							{ label: 'Backups', severity: 'warning' },
							{ label: 'UPS', severity: 'info' },
						],
					},
				},
			})
		).body.content,
		{
			template: 'status',
			label: 'Backups late',
			severity: 'warning',
			checks: [
				{ label: 'Disks', severity: 'success' },
				{ label: 'Backups', severity: 'warning' },
				{ label: 'UPS', severity: 'info' },
			],
		},
	);
	assert.deepEqual(templatesWith(widgetTemplates, 'checks'), ['status']);
	const check = contentFields('widget', 'update').find(({ name }) => name === 'statusChecks')
		.options[0].values;
	assert.deepEqual(
		check.find(({ name }) => name === 'severity').options.map(({ value }) => value),
		['info', 'success', 'warning', 'critical'],
	);
});

test('a stat row sends progress only when filled in, and a saved row gains none', () => {
	assert.deepEqual(
		widget('stat_list', {
			statListStatRows: {
				item: [
					{ label: 'Disk', value: '75%', unit: '', progress: '0.75' },
					{ label: 'Up', value: '99', unit: '', progress: '' },
					{ label: 'Idle', value: '0%', unit: '', progress: 0 },
				],
			},
		}).stat_rows,
		[
			{ label: 'Disk', value: '75%', progress: 0.75 },
			{ label: 'Up', value: '99' },
			{ label: 'Idle', value: '0%', progress: 0 },
		],
	);
	assert.throws(
		() =>
			widget('stat_list', {
				statListStatRows: { item: [{ label: 'Disk', value: '75%', progress: '75%' }] },
			}),
		/Progress takes a number, got "75%"/,
	);

	// n8n fills every sub-field of a stored row with its default, so a row saved before Progress
	// existed must not come back with a bar at 0
	const parameters = {
		resource: 'widget',
		operation: 'create',
		slug: 'a',
		name: 'A',
		template: 'stat_list',
		statListStatRows: { item: [{ label: 'Up', value: '99' }] },
	};
	const node = {
		id: '1',
		name: 'PushWard',
		type: 'n8n-nodes-pushward.pushWard',
		typeVersion: 1,
		position: [0, 0],
		parameters,
	};
	const resolved = NodeHelpers.getNodeParameters(
		description.properties,
		parameters,
		true,
		false,
		node,
		description,
	);
	assert.deepEqual(resolved.statListStatRows.item, [
		{ label: 'Up', value: '99', unit: '', progress: '' },
	]);
	assert.deepEqual(widget('stat_list', resolved).stat_rows, [{ label: 'Up', value: '99' }]);
});
