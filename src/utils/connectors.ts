// claude.ai connectors show up as UUID server names — infer the product from the tools called.
const TOOL_SETS: [string, Set<string>][] = [
  ['Google Drive', new Set([
    'search_files', 'read_file_content', 'download_file_content', 'get_file_metadata', 'list_recent_files',
    'get_file_permissions', 'copy_file', 'create_file', 'update_file', 'share_file', 'trash_file',
    'list_shared_drives', 'get_shared_drive_metadata', 'list_file_revisions',
  ])],
  ['Gmail', new Set([
    'search_threads', 'get_thread', 'get_message', 'create_draft', 'send_message', 'list_labels',
    'label_thread', 'list_drafts', 'reply', 'forward', 'trash_thread',
  ])],
  ['Google Calendar', new Set([
    'list_events', 'get_event', 'create_event', 'update_event', 'delete_event', 'list_calendars',
    'search_events', 'suggest_time', 'respond_to_event',
  ])],
  ['Google Docs',   new Set(['read_doc', 'update_doc'])],
  ['Google Sheets', new Set(['get_values', 'update_values', 'append_values', 'get_spreadsheet'])],
  ['Google Slides', new Set(['read_presentation', 'read_slide_page'])],
  ['Meetings',      new Set(['list_meetings', 'get_meeting', 'get_meeting_transcript'])],
]

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i

export function connectorName(server: string, tools: string[]): string {
  if (tools.some(t => t.startsWith('clickup_'))) return 'ClickUp'
  if (tools.some(t => t.startsWith('slack_')))   return 'Slack'
  for (const [name, set] of TOOL_SETS) {
    if (tools.length > 0 && tools.filter(t => set.has(t)).length > tools.length / 2) return name
  }
  return UUID_LIKE.test(server) ? `Connector ${server.slice(0, 8)}` : server
}
