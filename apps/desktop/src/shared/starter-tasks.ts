import type { MessageKey } from './i18n'

export type StarterTemplate = {
  readonly id: string
  readonly role: string
  readonly name: MessageKey
  readonly needs: MessageKey
  readonly tasks: readonly [MessageKey, MessageKey, MessageKey, MessageKey]
}

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: 'assistant',
    role: 'Personal assistant',
    name: 'chat.starter.assistant.name',
    needs: 'chat.starter.assistant.needs',
    tasks: [
      'chat.starter.assistant.task1',
      'chat.starter.assistant.task2',
      'chat.starter.assistant.task3',
      'chat.starter.assistant.task4',
    ],
  },
  {
    id: 'coder',
    role: 'Coding lead',
    name: 'chat.starter.coder.name',
    needs: 'chat.starter.coder.needs',
    tasks: [
      'chat.starter.coder.task1',
      'chat.starter.coder.task2',
      'chat.starter.coder.task3',
      'chat.starter.coder.task4',
    ],
  },
  {
    id: 'researcher',
    role: 'Research',
    name: 'chat.starter.researcher.name',
    needs: 'chat.starter.researcher.needs',
    tasks: [
      'chat.starter.researcher.task1',
      'chat.starter.researcher.task2',
      'chat.starter.researcher.task3',
      'chat.starter.researcher.task4',
    ],
  },
  {
    id: 'briefer',
    role: 'Briefings',
    name: 'chat.starter.briefer.name',
    needs: 'chat.starter.briefer.needs',
    tasks: [
      'chat.starter.briefer.task1',
      'chat.starter.briefer.task2',
      'chat.starter.briefer.task3',
      'chat.starter.briefer.task4',
    ],
  },
  {
    id: 'writer',
    role: 'Writing',
    name: 'chat.starter.writer.name',
    needs: 'chat.starter.writer.needs',
    tasks: [
      'chat.starter.writer.task1',
      'chat.starter.writer.task2',
      'chat.starter.writer.task3',
      'chat.starter.writer.task4',
    ],
  },
]

export const DEFAULT_STARTER_TEMPLATE = 'assistant'

export function starterForRole(role: string | null | undefined): StarterTemplate | null {
  if (!role) return null
  return STARTER_TEMPLATES.find((template) => template.role === role) ?? null
}
