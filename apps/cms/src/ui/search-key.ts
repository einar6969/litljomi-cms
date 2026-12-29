/**
 * ⌘K or Ctrl+K, with nothing else held: the key of universal search (ui/Sidebar). One place takes it
 * first: a text with words selected, or the caret in a link, where it opens „Tengill“
 * (editor/form/rich-text-links). Both read the key here, so the text never takes a key the search
 * would not have had.
 */
export const isSearchKey = (event: KeyboardEvent): boolean => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k';
