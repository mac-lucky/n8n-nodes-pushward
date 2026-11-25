import { jsonParse, tryToParseDateTime, type IDataObject } from 'n8n-workflow';
import {
	findTemplate,
	paramName,
	type ContentField,
	type ContentTemplate,
} from './contentTemplates';

export interface Mapped {
	body?: IDataObject;
	headers?: IDataObject;
}

const isBlank = (value: unknown) => value === '' || value === null || value === undefined;

function compact(fields: IDataObject): IDataObject {
	return Object.fromEntries(Object.entries(fields).filter(([, value]) => !isBlank(value)));
}

// Objects become JSON text unless they have a text form of their own (dates). n8n's vm expression
// engine passes a DateTime as a plain snapshot, and an invalid one holds the current time in ts.
function text(value: unknown): string | undefined {
	if (isBlank(value)) return undefined;
	if (typeof value !== 'object') return String(value);
	const date = value as {
		isLuxonDateTime?: boolean;
		invalid?: unknown;
		ts?: number;
		o?: number;
		toJSON?: () => unknown;
	};
	if (date.isLuxonDateTime) {
		return date.invalid
			? 'Invalid DateTime'
			: tryToParseDateTime(new Date(date.ts as number))
					.setZone(date.o)
					.toISO();
	}
	return date.toJSON ? text(date.toJSON()) : JSON.stringify(value);
}

const listEntries = (value: unknown) =>
	(Array.isArray(value)
		? value.map((item) => text(item) ?? '')
		: (text(value) ?? '').split(',')
	).map((item) => item.trim());

export function list(value: unknown): string[] | undefined {
	const items = listEntries(value).filter(Boolean);
	return items.length ? items : undefined;
}

export function mapActions(buttons: IDataObject[] = []): IDataObject[] | undefined {
	const actions = buttons.map((button) =>
		compact(
			Object.fromEntries(
				Object.entries(button)
					.filter(([, value]) => value !== false)
					.map(([key, value]) => [
						key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
						value === true ? true : text(value),
					]),
			),
		),
	);
	return actions.length ? actions : undefined;
}

export function parseSnooze(value: unknown): number[] | undefined {
	return list(value)?.map((entry) => {
		if (!/^\d+$/.test(entry)) {
			throw new Error(`Snooze takes whole minutes separated by commas, got "${entry}"`);
		}
		return Number(entry);
	});
}

export function mapMetadata(pairs: IDataObject[] = []): IDataObject | undefined {
	const entries = pairs
		.map(({ key, value }) => [text(key), text(value)])
		.filter(([key, value]) => key && value);
	return entries.length ? Object.fromEntries(entries) : undefined;
}

export function mapAcknowledge(settings?: IDataObject): IDataObject {
	if (!settings) return {};
	return compact({
		acknowledge: compact({
			repeat_seconds: settings.repeatSeconds as number,
			expire_seconds: settings.expireSeconds as number,
			action_title: text(settings.actionTitle),
		}),
		tags: list(settings.tags),
		callback_url: text(settings.callbackUrl),
	});
}

export function mapMedia(file?: IDataObject): IDataObject | undefined {
	const url = text(file?.url);
	return url ? { url, type: text(file?.type) ?? 'image' } : undefined;
}

export function mapTarget(recipients?: IDataObject): IDataObject | undefined {
	const target = compact({
		groups: list(recipients?.groups),
		members: list(recipients?.members),
		tags: list(recipients?.tags),
	});
	return Object.keys(target).length ? target : undefined;
}

export function idempotencyHeaders(key: unknown): IDataObject {
	const value = text(key)?.trim();
	return value ? { 'Idempotency-Key': value } : {};
}

export function notificationOptions(
	additionalFields: IDataObject,
	actions: IDataObject,
	acknowledge: IDataObject,
): Mapped {
	const nested = (name: string, group: string) =>
		(additionalFields[name] as IDataObject | undefined)?.[group];

	return {
		body: compact({
			actions: mapActions(actions.button as IDataObject[] | undefined),
			...mapAcknowledge(acknowledge.settings as IDataObject | undefined),
			snooze: parseSnooze(additionalFields.snooze),
			// false is the API default, so leaving it off keeps the body of older workflows
			open_url_on_tap: toBoolean(additionalFields.openUrlOnTap, 'Open URL on Tap') || undefined,
			metadata: mapMetadata(nested('metadata', 'pair') as IDataObject[] | undefined),
			media: mapMedia(nested('media', 'file') as IDataObject | undefined),
			target: mapTarget(nested('target', 'recipients') as IDataObject | undefined),
		}),
		headers: idempotencyHeaders(additionalFields.idempotencyKey),
	};
}

// A picker value has no offset, so it is read in the workflow time zone.
function parseDate(value: unknown, zone: string) {
	const source = text(value);
	return source === undefined ? undefined : tryToParseDateTime(source, zone);
}

export function toRfc3339(value: unknown, zone: string): string | undefined {
	return parseDate(value, zone)?.toISO() as string | undefined;
}

export function toUnixSeconds(value: unknown, zone: string): number | undefined {
	const date = parseDate(value, zone);
	return date && Math.floor(date.toSeconds());
}

function toNumber(value: unknown, label: string): number | undefined {
	if (isBlank(value) || (typeof value === 'string' && !value.trim())) return undefined;
	const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
	if (!Number.isFinite(number)) throw new Error(`${label} takes a number, got "${text(value)}"`);
	return number;
}

// A hole would shift every later point, so only a list with nothing in it counts as unset.
// When entries may be null, a list of only empty entries is sent as nulls and the API rules on it.
// A string ending in a comma is refused: it is either a typo or a joined list whose newest day is
// null, and guessing wrong would move every value by one day.
function toNumberList(
	value: unknown,
	label: string,
	nullable = false,
): Array<number | null> | undefined {
	const empty = nullable
		? Array.isArray(value)
			? !value.length
			: !text(value)?.trim()
		: !list(value);
	if (empty) return undefined;
	const entries = listEntries(value);
	if (nullable && typeof value === 'string' && !entries.at(-1)) {
		throw new Error(
			`${label} ends with an empty entry in "${text(value)}": write null for a last day without data or drop the comma, or pass the array instead of a joined string`,
		);
	}
	return entries.map((entry) => {
		if (nullable && (!entry || entry === 'null')) return null;
		if (!entry) throw new Error(`${label} has a blank entry in "${text(value)}"`);
		return toNumber(entry, label) as number;
	});
}

function toBoolean(value: unknown, label: string): boolean | undefined {
	if (isBlank(value)) return undefined;
	if (value === true || value === 'true') return true;
	if (value === false || value === 'false') return false;
	throw new Error(`${label} takes true or false, got "${text(value)}"`);
}

function parseJsonObject(value: unknown, label: string): IDataObject | undefined {
	if (isBlank(value)) return undefined;
	const parsed =
		typeof value === 'string'
			? jsonParse<unknown>(value, { errorMessage: `${label} is not valid JSON` })
			: value;
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new Error(`${label} must be a JSON object`);
	}
	return parsed as IDataObject;
}

type ToDate = (value: unknown) => string | number | undefined;

function mapField(field: ContentField, value: unknown, toDate: ToDate): unknown {
	switch (field.type) {
		case 'number':
			return toNumber(value, field.displayName);
		case 'boolean':
			return toBoolean(value, field.displayName);
		case 'dateTime':
			return toDate(value);
		case 'stringList':
			return list(value);
		case 'numberList':
			return toNumberList(value, field.displayName, field.nullable);
		case 'json':
			return parseJsonObject(value, field.displayName);
		case 'options': {
			const picked = text(value);
			// own keys only: "toString" or "__proto__" from an expression must reach the API as typed
			return picked &&
				field.renamed &&
				Object.prototype.hasOwnProperty.call(field.renamed, picked)
				? field.renamed[picked]
				: picked;
		}
		case 'rows': {
			const rows = (((value as IDataObject | undefined)?.item ?? []) as IDataObject[])
				.map((row) => mapFields(field.fields ?? [], (sub) => row[sub.key], toDate))
				.filter((row) => Object.keys(row).length);
			if (field.keyedByName) {
				const entries = rows
					.filter((row) => row.name !== undefined && row.value !== undefined)
					.map((row) => [row.name as string, row.value]);
				return entries.length ? Object.fromEntries(entries) : undefined;
			}
			return rows.length ? rows : undefined;
		}
		default:
			return text(value);
	}
}

function mapFields(
	fields: ContentField[],
	read: (field: ContentField) => unknown,
	toDate: ToDate,
): IDataObject {
	return compact(
		Object.fromEntries(
			fields.map((field) => [field.key, mapField(field, read(field), toDate)]),
		) as IDataObject,
	);
}

const serverOwnedKeys = [
	'warning_pushed',
	'snoozed_until',
	'answer',
	'answer_round',
	'paused_at',
	'paused_seconds',
	'log_backlog',
];

export function mapContent(
	templates: ContentTemplate[],
	name: string,
	values: IDataObject,
	toDate: ToDate,
): IDataObject {
	const extra = parseJsonObject(values.extraContent, 'Extra Content') ?? {};
	return {
		// A blank template is Keep Current on Update: sending one would replace the stored layout.
		...(name && {
			template: name,
			...mapFields(
				findTemplate(templates, name).fields,
				({ key }) => values[paramName(name, key)],
				toDate,
			),
		}),
		...Object.fromEntries(Object.entries(extra).filter(([key]) => !serverOwnedKeys.includes(key))),
	};
}

const contentIfAny = (content: IDataObject) => (Object.keys(content).length ? content : undefined);

// n8n does not enforce required on a fixed collection, and an untouched JSON field holds {}.
// This reads the mapped content so Extra Content can still supply the key.
export function assertRequiredContent(
	templates: ContentTemplate[],
	name: string,
	content: IDataObject,
): void {
	const isMissing = (value: unknown) =>
		isBlank(value) || (typeof value === 'object' && !Object.keys(value as object).length);
	const template = findTemplate(templates, name);
	const missing = template.fields
		.filter(({ required, key }) => required && isMissing(content[key]))
		.map(({ displayName }) => displayName);
	if (missing.length) throw new Error(`The ${template.name} template needs ${missing.join(', ')}`);
}

const nestedTarget = (additional: IDataObject) =>
	mapTarget((additional.target as IDataObject | undefined)?.recipients as IDataObject | undefined);

export function mapActivityCreate(
	slug: unknown,
	name: unknown,
	additional: IDataObject,
): IDataObject {
	return compact({
		slug: text(slug),
		name: text(name),
		priority: toNumber(additional.priority, 'Priority'),
		ended_ttl: toNumber(additional.endedTtl, 'Ended TTL'),
		stale_ttl: toNumber(additional.staleTtl, 'Stale TTL'),
		dismissal_ttl: toNumber(additional.dismissalTtl, 'Dismissal TTL'),
		target: nestedTarget(additional),
	});
}

export function mapActivityPatch(content: IDataObject, additional: IDataObject): IDataObject {
	return compact({ content: contentIfAny(content), sound: text(additional.sound) });
}

export function mapActivityEnd(additional: IDataObject): IDataObject {
	return compact({ dismissal_ttl: toNumber(additional.dismissalTtl, 'Dismissal TTL') });
}

const widgetSettings = (additional: IDataObject) => ({
	push_throttle: toNumber(additional.pushThrottle, 'Push Throttle'),
	stale_after: toNumber(additional.staleAfter, 'Stale After'),
});

export function mapWidgetCreate(
	slug: unknown,
	name: unknown,
	content: IDataObject,
	additional: IDataObject,
): IDataObject {
	return compact({
		slug: text(slug),
		name: text(name),
		content,
		...widgetSettings(additional),
		target: nestedTarget(additional),
	});
}

export function mapWidgetPatch(content: IDataObject, additional: IDataObject): IDataObject {
	return compact({
		content: contentIfAny(content),
		name: text(additional.name),
		...widgetSettings(additional),
	});
}

export function mapSchedule(schedule: IDataObject, zone: string): Mapped {
	if (schedule.scheduleType !== 'recurring') {
		return { body: compact({ send_at: toRfc3339(schedule.sendAt, zone) }) };
	}

	const options = (schedule.recurrenceOptions ?? {}) as IDataObject;
	return {
		body: compact({
			send_at: toRfc3339(options.sendAt, zone),
			recurrence: compact({
				cron: text(schedule.cron),
				timezone: text(schedule.timezone),
				count: options.count as number,
				until: toRfc3339(options.until, zone),
			}),
		}),
	};
}

function toMinutes(value: unknown, label: string): number {
	const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text(value)?.trim() ?? '');
	if (!match) {
		throw new Error(`Schedule ${label} takes a 24-hour time as HH:MM, got "${text(value) ?? ''}"`);
	}
	return Number(match[1]) * 60 + Number(match[2]);
}

// A window must be filled in once added: a half-read one would mute all day instead.
export function mapMuteSchedule(window: IDataObject | undefined, zone: string) {
	if (!window) return undefined;
	const start = toMinutes(window.startTime, 'Start Time');
	const end = toMinutes(window.endTime, 'End Time');
	if (start === end) {
		throw new Error(
			`Schedule Start Time and End Time are both ${text(window.startTime)?.trim()}, a window needs two different times`,
		);
	}
	return { start_minute: start, end_minute: end, time_zone: text(window.timeZone)?.trim() || zone };
}

export function mapMuteCreate(mute: IDataObject, zone: string): IDataObject {
	const additional = (mute.additionalFields ?? {}) as IDataObject;
	return compact({
		target: text(mute.target),
		applies_to: text(mute.appliesTo),
		mode: text(mute.mode),
		label: text(additional.label),
		until: toRfc3339(additional.until, zone),
		schedule: mapMuteSchedule(
			(mute.schedule as IDataObject | undefined)?.window as IDataObject | undefined,
			zone,
		),
	});
}
