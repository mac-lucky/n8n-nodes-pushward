import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { PushWard } from '../dist/nodes/PushWard/PushWard.node.js';

const { NodeHelpers, Workflow } = createRequire(import.meta.url)('n8n-workflow');

const { description } = new PushWard();

const nodeWith = (parameters) => ({
	id: '1',
	name: 'PushWard',
	type: 'n8n-nodes-pushward.pushWard',
	typeVersion: 1,
	position: [0, 0],
	parameters,
});

const operations = description.properties.find(
	({ name, displayOptions }) => name === 'operation' && displayOptions.show.resource[0] === 'mute',
).options;

const operation = (value) => operations.find((option) => option.value === value);

// n8n fills in the defaults of every shown parameter before it runs the node
const resolved = (parameters) =>
	NodeHelpers.getNodeParameters(
		description.properties,
		{ resource: 'mute', ...parameters },
		true,
		false,
		nodeWith(parameters),
		description,
	);

async function createBody(parameters, zone = 'UTC') {
	const { routing } = operation('create');
	const values = resolved({ operation: 'create', ...parameters });
	const context = {
		getNode: () => nodeWith(values),
		getNodeParameter: (name, fallback) => values[name] ?? fallback,
		getTimezone: () => zone,
	};
	let request = { body: {}, headers: {} };
	for (const preSend of routing.send.preSend) {
		request = await preSend.call(context, request);
	}
	return request.body;
}

function expression(value, parameters) {
	const node = nodeWith(parameters);
	const workflow = new Workflow({
		nodes: [node],
		connections: {},
		active: false,
		nodeTypes: { getByNameAndVersion: () => ({ description }) },
	});
	return workflow.expression.getParameterValue(
		value,
		null,
		0,
		0,
		node.name,
		[{ json: {} }],
		'manual',
		{},
	);
}

test('Mute offers Create, Delete and Get Many, after Live Activity in the resource list', () => {
	assert.deepEqual(
		operations.map(({ value }) => value),
		['create', 'delete', 'getAll'],
	);
	const resource = description.properties.find(({ name }) => name === 'resource');
	assert.deepEqual(
		resource.options.find(({ value }) => value === 'mute'),
		{
			name: 'Mute',
			value: 'mute',
		},
	);
});

test('Get Many lists /app/mutes and returns one item per mute', () => {
	const { routing } = operation('getAll');

	assert.deepEqual(routing.request, { method: 'GET', url: '/app/mutes' });
	assert.deepEqual(routing.output.postReceive, [
		{ type: 'rootProperty', properties: { property: 'mutes' } },
	]);
});

test('Delete calls the URL-encoded mute path and returns a confirmation item', () => {
	const { routing } = operation('delete');
	const parameters = { resource: 'mute', operation: 'delete', muteId: 'a/b c' };

	assert.equal(routing.request.method, 'DELETE');
	assert.equal(expression(routing.request.url, parameters), '/app/mutes/a%2Fb%20c');
	assert.deepEqual(expression(routing.output.postReceive[0].properties.value, parameters), {
		id: 'a/b c',
		deleted: true,
	});
});

test('Create posts to /app/mutes with both and silent when left alone', async () => {
	assert.deepEqual(operation('create').routing.request, { method: 'POST', url: '/app/mutes' });
	assert.deepEqual(await createBody({ target: 'grafana' }), {
		target: 'grafana',
		applies_to: 'both',
		mode: 'silent',
	});
});

test('Create sends every field it was given', async () => {
	assert.deepEqual(
		await createBody({
			target: '*',
			appliesTo: 'notifications',
			mode: 'off',
			schedule: { window: { startTime: '09:30', endTime: '17:00', timeZone: 'Europe/Warsaw' } },
			additionalFields: { label: 'Maintenance', until: '2026-12-01T06:00:00' },
		}),
		{
			target: '*',
			applies_to: 'notifications',
			mode: 'off',
			label: 'Maintenance',
			until: '2026-12-01T06:00:00.000Z',
			schedule: { start_minute: 570, end_minute: 1020, time_zone: 'Europe/Warsaw' },
		},
	);
});

test('Until without an offset is read in the workflow time zone', async () => {
	const body = await createBody(
		{ target: 'n8n', additionalFields: { until: '2026-12-01T06:00:00' } },
		'Europe/Warsaw',
	);
	assert.equal(body.until, '2026-12-01T06:00:00.000+01:00');
});

test('a schedule that ends before it starts wraps past midnight', async () => {
	const { schedule } = await createBody({
		target: 'n8n',
		schedule: { window: { startTime: '22:00', endTime: '7:05', timeZone: '' } },
	});
	assert.deepEqual(schedule, { start_minute: 1320, end_minute: 425, time_zone: 'UTC' });
});

test('a schedule without a time zone takes the workflow time zone', async () => {
	const { schedule } = await createBody(
		{ target: 'n8n', schedule: { window: { startTime: '00:00', endTime: '23:59' } } },
		'America/New_York',
	);
	assert.deepEqual(schedule, { start_minute: 0, end_minute: 1439, time_zone: 'America/New_York' });
});

test('a schedule that starts when it ends is refused before the request', async () => {
	await assert.rejects(
		createBody({ target: 'n8n', schedule: { window: { startTime: '22:00', endTime: '22:00' } } }),
		{ name: 'NodeOperationError', message: /both 22:00, a window needs two different times/ },
	);
});

test('a schedule time that is not HH:MM is refused, a blank one too', async () => {
	for (const [window, message] of [
		[
			{ startTime: '24:00', endTime: '07:00' },
			/Start Time takes a 24-hour time as HH:MM, got "24:00"/,
		],
		[{ startTime: '22:00', endTime: '7pm' }, /End Time takes a 24-hour time as HH:MM, got "7pm"/],
		[{ startTime: '22:00', endTime: '' }, /End Time takes a 24-hour time as HH:MM, got ""/],
	]) {
		await assert.rejects(createBody({ target: 'n8n', schedule: { window } }), {
			name: 'NodeOperationError',
			message,
		});
	}
});

test('the Account permission notice shows on every mute operation', () => {
	const notice = description.properties.find(({ name }) => name === 'muteNotice');

	assert.equal(notice.type, 'notice');
	assert.deepEqual(notice.displayOptions.show, { resource: ['mute'] });
	assert.match(
		notice.displayName,
		/Account permission: read for Get Many, manage for Create and Delete/,
	);
	assert.match(notice.displayName, /Every key starts without it, the default key included/);
});
