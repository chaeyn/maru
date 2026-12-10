export function personDisplayName(person: {
  readonly personName: string | null | undefined
  readonly localName: string | null
}): string | null {
  return person.personName ?? person.localName
}
