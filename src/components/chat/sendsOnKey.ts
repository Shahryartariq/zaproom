/** Does this key press send the message? Enter does, or Ctrl/Cmd+Enter with that setting off. */
export function sendsOnKey(e: React.KeyboardEvent, enterToSend: boolean): boolean {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) return false;
  return enterToSend ? !e.shiftKey : e.ctrlKey || e.metaKey;
}
