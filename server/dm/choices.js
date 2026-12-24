// Suggested actions. The DM may end a reply with a block like
//
//   [choices]
//   - I pry the grate open with my sword.
//   - I call down into the dark.
//
// which the table shows as buttons beside the free-text box. They are only
// suggestions: picking one sends it as an ordinary player message.

const MARKER = /^[ \t]*\[choices\][ \t]*$/im;
export const MAX_CHOICES = 4;
const MAX_LENGTH = 140;

/** Split a reply's text into the narration to show and the suggestions after the marker. */
export function splitChoices(text) {
  const match = MARKER.exec(text);
  if (!match) return { narration: text.trim(), choices: [] };
  const seen = new Set();
  const choices = [];
  for (const line of text.slice(match.index + match[0].length).split('\n')) {
    const choice = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
    if (!choice || seen.has(choice.toLowerCase())) continue;
    seen.add(choice.toLowerCase());
    choices.push(choice);
    if (choices.length === MAX_CHOICES) break;
  }
  return { narration: text.slice(0, match.index).trim(), choices };
}
