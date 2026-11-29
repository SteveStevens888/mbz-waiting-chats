export type Waiting = { id: string; name: string; color: string; since: number; link?: string }

declare module 'claude-code' {
  interface PluginState {
    'mbz-waiting-chats': { waiting: Waiting[]; now: number }
  }
}
