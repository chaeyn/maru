import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { MAX_ATTACHMENT_BYTES } from '../../shared/assistant'
import type { GroupMemberName } from '../../shared/groupRouting'
import { fileToAttachment, revokePending, toPendingFile, type PendingFile } from './attachmentModel'
import { AttachmentList } from './Attachments'
import { composerDrafts } from './composerDrafts'
import { applyComposerTextEdit, continueComposerList } from './composerListContinue'
import { usePortalContainer } from './context'
import { formatBytes } from './format'
import {
  filterMentionMembers,
  findMentionTrigger,
  formatMentionToken,
  mentionOptionId,
} from './groupMentions'
import { Icon } from './icons'
import { MentionText } from './MentionText'
import { MentionPicker } from './MentionPicker'
import { IconButton } from './ui'

export type ComposerHandle = { addFiles(files: File[]): void; focus(): void }

/** A reply or an edit the composer is working on; `id` changes when a new one starts. */
export type ComposerIntent =
  | { kind: 'reply'; id: string; sender: string; quote: string }
  | { kind: 'edit'; id: string; text: string }

type Props = {
  ref?: Ref<ComposerHandle>
  /** Also the input's accessible name. */
  placeholder: string
  /** Narrow composers (the rail) leave out the voice button. */
  compact?: boolean
  running: boolean
  /** A stop was sent and the run has not ended yet: Stop shows as disabled "Stopping…". */
  stopping?: boolean
  /** Send's name while running; the chat queues messages, a Worker takes them right away. */
  runningSendLabel?: string
  /** Blocks sending (for example while the Gateway is offline); typing and attaching still work. */
  disabled: boolean
  /** Bottom-row controls after Attach, such as the permission menu. */
  leading?: ReactNode
  /** Bottom-row controls before Voice and Send, such as the model and effort menus. */
  trailing?: ReactNode
  /** A problem from the controls, shown with attachment errors above the box. */
  notice?: string | null
  onSend(text: string, files: File[]): void
  onAbort(): void
  intent?: ComposerIntent | null
  onCancelIntent?(): void
  /** Up arrow in an empty composer edits the user's last message, when there is one. */
  onEditLast?(): void
  /** Starts a new topic (inserts a topic divider in the current conversation). */
  onNewTopic?(): void
  /** Shortcut hint shown next to New topic in the composer + menu. */
  newTopicShortcut?: string
  /**
   * The conversation this composer writes to. Unsent text is kept per key in
   * the draft store, so a remount, pane close, or bot switch never loses it.
   */
  draftKey?: string | null
  /** Group chats: member bots offered by the `@mention` picker. Empty/omitted in 1:1 chats. */
  mentionMembers?: readonly GroupMemberName[]
}

const MAX_LABEL = formatBytes(MAX_ATTACHMENT_BYTES)

export function Composer({
  ref,
  placeholder,
  compact = false,
  running,
  stopping = false,
  runningSendLabel = 'Queue message',
  disabled,
  leading,
  trailing,
  notice,
  onSend,
  onAbort,
  intent = null,
  onCancelIntent,
  onEditLast,
  onNewTopic,
  newTopicShortcut,
  draftKey = null,
  mentionMembers,
}: Props) {
  const container = usePortalContainer()
  const mentionListId = useId()
  const storedDraft = () => (draftKey ? composerDrafts.get(draftKey) : '')
  const [text, setLocalText] = useState(storedDraft)
  const [seenDraftKey, setSeenDraftKey] = useState(draftKey)
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null)
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)
  const [seenMentionKey, setSeenMentionKey] = useState<string | null>(null)
  const [activeMention, setActiveMention] = useState(0)
  if (draftKey !== seenDraftKey) {
    setSeenDraftKey(draftKey)
    setLocalText(storedDraft())
    setSelection(null)
    setDismissedAt(null)
    setSeenMentionKey(null)
    setActiveMention(0)
  }
  // Editing a sent message borrows the input; the draft underneath stays stored.
  const editing = intent?.kind === 'edit'
  const setText = (next: string) => {
    setLocalText(next)
    if (draftKey && !editing) composerDrafts.set(draftKey, next)
  }
  const [pending, setPending] = useState<PendingFile[]>([])
  const [error, setError] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const highlightRef = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  const hasMentionPicker = Boolean(mentionMembers && mentionMembers.length > 0)
  const mentionTrigger =
    hasMentionPicker && selection ? findMentionTrigger(text, selection.start, selection.end) : null
  if (dismissedAt !== null && mentionTrigger?.start !== dismissedAt) {
    setDismissedAt(null)
  }
  const mentionCandidates =
    mentionTrigger && dismissedAt !== mentionTrigger.start && mentionMembers
      ? filterMentionMembers(mentionMembers, mentionTrigger.query)
      : []
  const mentionOpen = mentionCandidates.length > 0
  const mentionTriggerKey = mentionTrigger
    ? `${String(mentionTrigger.start)}:${mentionTrigger.query}`
    : null
  if (mentionTriggerKey !== seenMentionKey) {
    setSeenMentionKey(mentionTriggerKey)
    setActiveMention(0)
  }
  const activeMentionIndex = mentionOpen ? Math.min(activeMention, mentionCandidates.length - 1) : 0
  const activeMentionMember = mentionOpen ? mentionCandidates[activeMentionIndex] : undefined
  const activeMentionId = activeMentionMember
    ? mentionOptionId(mentionListId, activeMentionMember.id)
    : undefined
  const showMentionColor = Boolean(hasMentionPicker && text.length > 0 && !composing)

  const syncHighlight = () => {
    const element = input.current
    const highlight = highlightRef.current
    if (!element || !highlight) return
    highlight.scrollTop = element.scrollTop
    const gutter = element.offsetWidth - element.clientWidth
    highlight.style.paddingRight = gutter > 0 ? `calc(var(--space-2) + ${gutter}px)` : ''
  }

  useEffect(() => {
    syncHighlight()
  }, [text, showMentionColor])

  const syncSelection = (element: HTMLTextAreaElement) => {
    if (!hasMentionPicker) return
    const start = element.selectionStart ?? element.value.length
    const end = element.selectionEnd ?? start
    setSelection((current) =>
      current && current.start === start && current.end === end ? current : { start, end },
    )
  }

  const pickMention = (member: GroupMemberName) => {
    if (!mentionTrigger || !mentionMembers) return
    const token = formatMentionToken(member, mentionMembers)
    const inserted = `${token} `
    const edit = { start: mentionTrigger.start, end: mentionTrigger.end, text: inserted }
    const element = input.current
    const nextCursor = edit.start + inserted.length
    if (element) {
      applyComposerTextEdit(element, edit)
      setText(element.value)
      element.focus({ preventScroll: true })
      element.setSelectionRange(nextCursor, nextCursor)
      resize()
    } else {
      setText(text.slice(0, edit.start) + inserted + text.slice(edit.end))
    }
    setSelection({ start: nextCursor, end: nextCursor })
    setDismissedAt(mentionTrigger.start)
    setActiveMention(0)
  }

  const focusAtEnd = () => {
    const element = input.current
    if (!element) return
    element.focus({ preventScroll: true })
    element.setSelectionRange(element.value.length, element.value.length)
  }

  const addFiles = (incoming: File[]) => {
    if (!incoming.length) return
    const tooLarge = incoming.filter((file) => file.size > MAX_ATTACHMENT_BYTES)
    const accepted = incoming.filter((file) => file.size <= MAX_ATTACHMENT_BYTES)
    setError(
      tooLarge.length
        ? `${tooLarge.map((file) => file.name).join(', ')} ${tooLarge.length > 1 ? 'are' : 'is'} over the ${MAX_LABEL} limit.`
        : null,
    )
    if (accepted.length) setPending((current) => [...current, ...accepted.map(toPendingFile)])
    focusAtEnd()
  }

  useImperativeHandle(ref, () => ({ addFiles, focus: () => input.current?.focus() }))

  const resize = () => {
    const element = input.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
  }

  // A restored draft (mount or a new conversation) sizes the input to its text.
  useEffect(() => {
    resize()
  }, [draftKey]) // eslint-disable-line react-hooks/exhaustive-deps -- resize reads the ref only

  // A new reply or edit (not every render) loads its text and moves focus to the input.
  const intentKey = intent ? `${intent.kind}:${intent.id}` : null
  const [seenIntent, setSeenIntent] = useState(intentKey)
  if (intentKey !== seenIntent) {
    setSeenIntent(intentKey)
    if (intent?.kind === 'edit') setText(intent.text)
  }
  useEffect(() => {
    const element = input.current
    if (!intentKey || !element) return
    element.focus()
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
    element.setSelectionRange(element.value.length, element.value.length)
  }, [intentKey])

  const canSend = !disabled && (text.trim().length > 0 || pending.length > 0)

  const clearPending = () => {
    for (const item of pending) revokePending(item)
    setPending([])
  }

  const send = () => {
    if (!canSend) return
    onSend(
      text.trim(),
      pending.map((item) => item.file),
    )
    if (editing) setLocalText(storedDraft())
    else setText('')
    setSelection(null)
    setDismissedAt(null)
    setActiveMention(0)
    clearPending()
    setError(null)
    window.requestAnimationFrame(resize)
  }

  const cancelIntent = () => {
    if (intent?.kind === 'edit') {
      setLocalText(storedDraft())
      window.requestAnimationFrame(resize)
    }
    onCancelIntent?.()
    input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (mentionOpen && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveMention((current) => (current + 1) % mentionCandidates.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveMention(
          (current) => (current - 1 + mentionCandidates.length) % mentionCandidates.length,
        )
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey) || (event.key === 'Tab' && !event.shiftKey)) {
        event.preventDefault()
        if (activeMentionMember) pickMention(activeMentionMember)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        if (mentionTrigger) setDismissedAt(mentionTrigger.start)
        return
      }
    }
    if (
      onNewTopic &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      event.shiftKey &&
      event.key.toLowerCase() === 'n'
    ) {
      event.preventDefault()
      event.stopPropagation()
      onNewTopic()
      return
    }
    if (event.key === 'Escape' && intent) {
      event.preventDefault()
      cancelIntent()
      return
    }
    if (event.key === 'ArrowUp' && !intent && text === '' && pending.length === 0 && onEditLast) {
      event.preventDefault()
      onEditLast()
      return
    }
    if (event.key === 'Enter' && event.shiftKey) {
      const element = event.currentTarget
      const edit = continueComposerList(element.value, element.selectionStart, element.selectionEnd)
      if (!edit) return
      event.preventDefault()
      applyComposerTextEdit(element, edit)
      setText(element.value)
      resize()
      return
    }
    if (event.key !== 'Enter') return
    event.preventDefault()
    send()
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = Array.from(event.clipboardData.files)
    if (!pasted.length) return
    event.preventDefault()
    addFiles(pasted)
  }

  const attachments = pending.map((item) =>
    fileToAttachment(item.file, item.previewUrl, item.localPath),
  )

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      {(error ?? notice) && (
        <p className="composer-error" role="alert">
          {error ?? notice}
        </p>
      )}
      <div className="composer-bar">
        {mentionOpen && (
          <MentionPicker
            id={mentionListId}
            members={mentionCandidates}
            activeIndex={activeMentionIndex}
            onHover={setActiveMention}
            onSelect={pickMention}
          />
        )}
        {intent && (
          <div
            className="composer-context"
            data-kind={intent.kind}
            role="status"
            aria-label={
              intent.kind === 'reply'
                ? `Replying to ${intent.sender}`
                : 'Editing your message. Sending replaces it and the replies after it.'
            }
          >
            {intent.kind === 'reply' ? (
              <span className="composer-context-text">
                <span className="composer-context-label">Replying to {intent.sender}</span>
                <span className="composer-context-quote">{intent.quote}</span>
              </span>
            ) : (
              <>
                <Icon name="edit" size={12} />
                <span className="composer-context-text">
                  Editing your message. Sending replaces it and the replies after it.
                </span>
              </>
            )}
            <IconButton
              label={intent.kind === 'reply' ? 'Cancel reply (Esc)' : 'Cancel edit (Esc)'}
              icon="close"
              iconSize={12}
              size="sm"
              onClick={cancelIntent}
            />
          </div>
        )}
        {pending.length > 0 && (
          <AttachmentList
            attachments={attachments}
            label="Files to send"
            size="sm"
            removable
            onRemove={(index) =>
              setPending((current) => {
                const victim = current[index]
                if (victim) revokePending(victim)
                return current.filter((_, i) => i !== index)
              })
            }
          />
        )}
        <div className="composer-field">
          {showMentionColor && mentionMembers && (
            <div ref={highlightRef} className="composer-highlight" aria-hidden="true">
              <MentionText text={text} members={mentionMembers} plain />
            </div>
          )}
          <textarea
            ref={input}
            className={showMentionColor ? 'composer-input is-mention-colored' : 'composer-input'}
            rows={1}
            value={text}
            placeholder={placeholder}
            aria-label={placeholder}
            aria-autocomplete={hasMentionPicker ? 'list' : undefined}
            aria-haspopup={hasMentionPicker ? 'listbox' : undefined}
            aria-controls={mentionOpen ? mentionListId : undefined}
            aria-activedescendant={mentionOpen ? activeMentionId : undefined}
            // The composer is where a chat starts, so it takes focus when the chat opens.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            onChange={(event) => {
              setText(event.target.value)
              syncSelection(event.currentTarget)
              resize()
            }}
            onScroll={syncHighlight}
            onSelect={(event) => syncSelection(event.currentTarget)}
            onClick={(event) => syncSelection(event.currentTarget)}
            onKeyUp={(event) => syncSelection(event.currentTarget)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onBlur={() => setSelection(null)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </div>
        <div className="composer-row">
          {onNewTopic ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger className="icon-button" aria-label="Attach or new topic">
                <Icon name="plus" />
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal container={container}>
                <DropdownMenu.Content className="menu" side="top" align="start" sideOffset={6}>
                  <DropdownMenu.Item className="menu-item" onSelect={() => picker.current?.click()}>
                    <Icon name="paperclip" />
                    Attach files
                  </DropdownMenu.Item>
                  <DropdownMenu.Item className="menu-item" onSelect={onNewTopic}>
                    <Icon name="compose" />
                    <span>New topic</span>
                    {newTopicShortcut && <kbd className="menu-shortcut">{newTopicShortcut}</kbd>}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          ) : (
            <IconButton label="Attach files" icon="plus" onClick={() => picker.current?.click()} />
          )}
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            data-testid="composer-file-input"
            onChange={(event) => {
              addFiles(Array.from(event.currentTarget.files ?? []))
              event.currentTarget.value = ''
            }}
          />
          {leading}
          <span className="composer-row-spacer" />
          {trailing}
          {!compact && <IconButton label="Voice input (coming soon)" icon="mic" disabled />}
          {running && (
            <IconButton
              className="send-button"
              data-variant="stop"
              data-state={stopping ? 'stopping' : undefined}
              label={stopping ? 'Stopping…' : 'Stop'}
              icon="stop"
              iconSize={16}
              disabled={stopping}
              onClick={onAbort}
            />
          )}
          <IconButton
            type="submit"
            className="send-button"
            label={
              running ? runningSendLabel : intent?.kind === 'edit' ? 'Send edited message' : 'Send'
            }
            icon="arrowUp"
            iconSize={16}
            disabled={!canSend}
          />
        </div>
      </div>
    </form>
  )
}
