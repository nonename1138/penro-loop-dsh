import { type State } from './messages.ts';
import type { Storage } from './storage.ts';
export interface HistoryPoint {
    commit?: string;
    through?: string;
}
/** Read a saved version, or the moment a message first entered the conversation. */
export declare function readPoint(current: State, storage: Storage, point: HistoryPoint): State;
/** Copy only the selected past and its sources; the parent's future stays there. */
export declare function retainedState(state: State): State;
