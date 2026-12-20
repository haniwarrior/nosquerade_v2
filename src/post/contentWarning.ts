import type {Note} from '../timeline/store';
/** undefined means no CW; an empty reason is still a warning. */
export function contentWarning(note:Pick<Note,'tags'>,fallback='閲覧注意'):string|undefined{
 const tag=note.tags.find(tag=>tag[0]==='content-warning');
 return tag?(tag[1]?.trim()||fallback):undefined;
}
