/**
 * contactCategories – category identity helpers shared by the vCard parser and
 * the Contacts view.
 *
 * A category has a **case-insensitive identity and a case-preserving display
 * form** (finding M-3 of the PR #2 review): `Work` and `work` denote the same
 * category, so groups, counts and rename/delete cover both spellings, while the
 * first-seen casing is what the UI shows and writes back. Before this, the parser
 * deduplicated `CATEGORIES:Work,work` case-sensitively while the "already
 * exists" check compared case-insensitively — so the list could offer `Work` and
 * `work` side by side, and a contact whose vCard said `work` did not show up in
 * the group labelled `Work`.
 *
 * Pure functions only: no Vue, no DAV.
 */

import type { Contact } from '../types'

/** Identity of a category name: trimmed and lower-cased. */
export function categoryKey(name: string): string {
  return name.trim().toLowerCase()
}

/** True when both names denote the same category (`Work` == `work`). */
export function sameCategory(a: string, b: string): boolean {
  return categoryKey(a) === categoryKey(b)
}

/**
 * Deduplicate names by their {@link categoryKey}, keeping the **first-seen
 * casing** and the input order. Blank names are dropped.
 */
export function uniqueCategories(names: Iterable<string>): string[] {
  const firstSeen = new Map<string, string>()
  for (const name of names) {
    const key = categoryKey(name)
    if (!key || firstSeen.has(key)) continue
    firstSeen.set(key, name)
  }
  return [...firstSeen.values()]
}

/** True when the contact carries `name` in any casing. */
export function contactHasCategory(contact: Contact, name: string): boolean {
  const key = categoryKey(name)
  return (contact.categories ?? []).some((category) => categoryKey(category) === key)
}
