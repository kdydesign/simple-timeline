export function primaryShortcut(event: { ctrlKey: boolean; metaKey: boolean }) {
  return /^Mac/.test(navigator.platform) ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}
