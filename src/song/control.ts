import type {PlaybackState} from './player';
/** Primitive snapshot ignores progress; stable across the scheduler's 100ms notifications. */
export function floatingSongSnapshot(state:PlaybackState){return state.id&&['starting','playing','paused'].includes(state.status)?JSON.stringify([state.id,state.status]):'';}
