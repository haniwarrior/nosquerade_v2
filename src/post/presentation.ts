import type { Note } from '../timeline/store';
import { replyTarget } from './reply';
// Presentation state is independent of React and actual CSS color values.
export interface PostDisplayState { header: 'standard' }
export function postPresentation(note: Note) {
  return { state: {header:'standard'} satisfies PostDisplayState, reply: replyTarget(note) };
}
