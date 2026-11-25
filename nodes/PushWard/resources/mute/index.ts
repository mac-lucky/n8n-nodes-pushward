import type { INodeProperties } from 'n8n-workflow';
import { applyMuteCreate } from '../../shared/preSend';

const showOnlyForMutes = {
	resource: ['mute'],
};

const showOnlyForCreate = {
	...showOnlyForMutes,
	operation: ['create'],
};

export const muteDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: showOnlyForMutes,
		},
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Mute a notification source or activity on every device of the account',
				action: 'Create a mute',
				routing: {
					request: {
						method: 'POST',
						url: '/app/mutes',
					},
					send: {
						preSend: [applyMuteCreate],
					},
				},
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a mute',
				action: 'Delete a mute',
				routing: {
					request: {
						method: 'DELETE',
						url: '=/app/mutes/{{ encodeURIComponent($parameter.muteId) }}',
					},
					output: {
						postReceive: [
							{
								type: 'set',
								properties: {
									value: '={{ { "id": $parameter.muteId, "deleted": true } }}',
								},
							},
						],
					},
				},
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get the mutes of the account, oldest first',
				action: 'Get many mutes',
				routing: {
					request: {
						method: 'GET',
						url: '/app/mutes',
					},
					output: {
						postReceive: [
							{
								type: 'rootProperty',
								properties: {
									property: 'mutes',
								},
							},
						],
					},
				},
			},
		],
		default: 'create',
	},
	{
		displayName:
			"The API key needs the Account permission: read for Get Many, manage for Create and Delete. Every key starts without it, the default key included: raise it in the app under Settings > Manage Keys.",
		name: 'muteNotice',
		type: 'notice',
		displayOptions: {
			show: showOnlyForMutes,
		},
		default: '',
	},
	{
		displayName: 'Mute ID',
		name: 'muteId',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				...showOnlyForMutes,
				operation: ['delete'],
			},
		},
		default: '',
		description: 'ID returned by Create or Get Many',
	},
	{
		displayName: 'Target',
		name: 'target',
		type: 'string',
		required: true,
		displayOptions: {
			show: showOnlyForCreate,
		},
		default: '',
		placeholder: 'e.g. grafana',
		description:
			'Notification source or activity slug, matched exactly, up to 128 characters. A mute on one source silences its critical alerts too. * pauses everything except critical alerts.',
	},
	{
		displayName: 'Applies To',
		name: 'appliesTo',
		type: 'options',
		displayOptions: {
			show: showOnlyForCreate,
		},
		options: [
			{ name: 'Both', value: 'both' },
			{
				name: 'Live Activities',
				value: 'activities',
				description: 'No new Live Activity starts and running ones update without sound',
			},
			{ name: 'Notifications', value: 'notifications' },
		],
		default: 'both',
	},
	{
		displayName: 'Mode',
		name: 'mode',
		type: 'options',
		displayOptions: {
			show: showOnlyForCreate,
		},
		options: [
			{
				name: 'Off',
				value: 'off',
				description: 'No push. The notification still shows in the app.',
			},
			{
				name: 'Silent',
				value: 'silent',
				description: 'Delivered without sound, banner or screen wake',
			},
		],
		default: 'silent',
		description: 'How muted notifications arrive. Live Activities behave the same in both modes.',
	},
	{
		displayName: 'Schedule',
		name: 'schedule',
		type: 'fixedCollection',
		placeholder: 'Add Schedule',
		displayOptions: {
			show: showOnlyForCreate,
		},
		default: {},
		description:
			'Mute only inside a daily window. One mute with a schedule and one without can exist for the same target.',
		options: [
			{
				displayName: 'Window',
				name: 'window',
				values: [
					{
						displayName: 'End Time',
						name: 'endTime',
						type: 'string',
						default: '',
						placeholder: 'e.g. 07:00',
						description:
							'End of the window as HH:MM on a 24-hour clock. Before Start Time the window runs past midnight.',
					},
					{
						displayName: 'Start Time',
						name: 'startTime',
						type: 'string',
						default: '',
						placeholder: 'e.g. 22:00',
						description: 'Start of the window as HH:MM on a 24-hour clock',
					},
					{
						displayName: 'Time Zone',
						name: 'timeZone',
						type: 'string',
						default: '',
						placeholder: 'e.g. Europe/Warsaw',
						description: 'IANA time zone of the window. Leave blank for the workflow time zone.',
					},
				],
			},
		],
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: {
			show: showOnlyForCreate,
		},
		default: {},
		options: [
			{
				displayName: 'Label',
				name: 'label',
				type: 'string',
				default: '',
				description: 'Name the app shows for the target, up to 100 characters',
			},
			{
				displayName: 'Until',
				name: 'until',
				type: 'dateTime',
				default: '',
				description:
					'When the mute ends, in the future. Without it the mute lasts until deleted. A time without an offset is read in the workflow time zone.',
			},
		],
	},
];
